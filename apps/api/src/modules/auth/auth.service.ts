import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Model } from 'mongoose';
import crypto from 'crypto';
import type {
  AdminRole,
  AdminUserSummary,
  AuthSettingsSummary,
  OAuthProvider,
} from '@wa-gateway/shared';
import { AdminUser, AdminUserDocument } from '../../schemas/admin-user.schema';
import {
  AuthSettings,
  AuthSettingsDocument,
} from '../../schemas/auth-settings.schema';

export interface AdminJwtPayload {
  sub: string;
  email: string;
  name: string;
  role: AdminRole;
}

interface OAuthStateEntry {
  provider: OAuthProvider;
  expiresAt: number;
}

interface ExchangeCodeEntry {
  accessToken: string;
  user: AdminUserSummary;
  expiresAt: number;
}

interface VerifiedOAuthProfile {
  provider: OAuthProvider;
  oauthId: string;
  email: string;
  name: string;
  avatarUrl?: string;
  githubUsername?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly pendingStates = new Map<string, OAuthStateEntry>();
  private readonly exchangeCodes = new Map<string, ExchangeCodeEntry>();

  constructor(
    @InjectModel(AdminUser.name)
    private readonly adminModel: Model<AdminUserDocument>,
    @InjectModel(AuthSettings.name)
    private readonly authSettingsModel: Model<AuthSettingsDocument>,
    private readonly jwtService: JwtService,
  ) {}

  private parseCsv(envKey: string): string[] {
    return (process.env[envKey] || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  getApiPublicUrl(): string {
    const port = process.env.PORT || '4000';
    return (
      process.env.API_PUBLIC_URL?.trim() || `http://localhost:${port}`
    ).replace(/\/+$/, '');
  }

  getWebPublicUrl(): string {
    const firstCorsOrigin = (process.env.CORS_ORIGIN || '')
      .split(',')
      .map((s) => s.trim())
      .find(Boolean);
    return (
      process.env.WEB_PUBLIC_URL?.trim() ||
      firstCorsOrigin ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
  }

  private getProviderConfig(provider: OAuthProvider) {
    if (provider === 'github') {
      const clientId = process.env.GITHUB_CLIENT_ID?.trim() || '';
      const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim() || '';
      return {
        enabled: Boolean(clientId && clientSecret),
        clientId,
        clientSecret,
        redirectUri: `${this.getApiPublicUrl()}/admin/auth/oauth/github/callback`,
      };
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    return {
      enabled: Boolean(clientId && clientSecret),
      clientId,
      clientSecret,
      redirectUri: `${this.getApiPublicUrl()}/admin/auth/oauth/google/callback`,
    };
  }

  getEnabledProviders(): OAuthProvider[] {
    const providers: OAuthProvider[] = [];
    if (this.getProviderConfig('github').enabled) providers.push('github');
    if (this.getProviderConfig('google').enabled) providers.push('google');
    return providers;
  }

  private pruneExpired() {
    const now = Date.now();
    for (const [k, v] of this.pendingStates.entries()) {
      if (now > v.expiresAt) this.pendingStates.delete(k);
    }
    for (const [k, v] of this.exchangeCodes.entries()) {
      if (now > v.expiresAt) this.exchangeCodes.delete(k);
    }
  }

  buildAuthorizationUrl(provider: OAuthProvider): string {
    const cfg = this.getProviderConfig(provider);
    if (!cfg.enabled) {
      throw new BadRequestException(
        `OAuth provider "${provider}" is not configured on this server.`,
      );
    }

    this.pruneExpired();
    if (this.pendingStates.size > 2000) {
      throw new BadRequestException(
        'Too many pending OAuth logins. Please try again shortly.',
      );
    }

    const state = crypto.randomBytes(32).toString('hex');
    this.pendingStates.set(state, {
      provider,
      expiresAt: Date.now() + 5 * 60_000,
    });

    if (provider === 'github') {
      const params = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: cfg.redirectUri,
        scope: 'read:user user:email',
        state,
      });
      return `https://github.com/login/oauth/authorize?${params.toString()}`;
    }

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async handleOAuthCallback(
    provider: OAuthProvider,
    code?: string,
    state?: string,
  ): Promise<string> {
    if (!code || !state) {
      throw new UnauthorizedException('Missing OAuth code or state parameter');
    }

    this.pruneExpired();
    const savedState = this.pendingStates.get(state);
    this.pendingStates.delete(state);

    if (!savedState || savedState.provider !== provider || Date.now() > savedState.expiresAt) {
      throw new UnauthorizedException('Invalid or expired OAuth state');
    }

    const profile =
      provider === 'github'
        ? await this.fetchGithubProfile(code)
        : await this.fetchGoogleProfile(code);

    const user = await this.authorizeAndUpsertUser(profile);

    const payload: AdminJwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };
    const accessToken = await this.jwtService.signAsync(payload);

    const exchangeCode = crypto.randomBytes(32).toString('hex');
    this.exchangeCodes.set(exchangeCode, {
      accessToken,
      user,
      expiresAt: Date.now() + 60_000,
    });

    return exchangeCode;
  }

  exchangeOAuthCode(code: string): { accessToken: string; user: AdminUserSummary } {
    if (!code?.trim()) {
      throw new UnauthorizedException('Missing OAuth exchange code');
    }

    this.pruneExpired();
    const entry = this.exchangeCodes.get(code.trim());
    this.exchangeCodes.delete(code.trim());

    if (!entry || Date.now() > entry.expiresAt) {
      throw new UnauthorizedException('Invalid or expired OAuth exchange code');
    }

    return {
      accessToken: entry.accessToken,
      user: entry.user,
    };
  }

  private async fetchGithubProfile(code: string): Promise<VerifiedOAuthProfile> {
    const cfg = this.getProviderConfig('github');
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code,
        redirect_uri: cfg.redirectUri,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new UnauthorizedException(
        tokenJson.error_description || 'Failed to exchange GitHub OAuth token',
      );
    }

    const headers = {
      Authorization: `Bearer ${tokenJson.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'WA-Gateway-OAuth',
    };

    const [userRes, emailsRes] = await Promise.all([
      fetch('https://api.github.com/user', {
        headers,
        signal: AbortSignal.timeout(10_000),
      }),
      fetch('https://api.github.com/user/emails', {
        headers,
        signal: AbortSignal.timeout(10_000),
      }),
    ]);

    if (!userRes.ok) {
      throw new UnauthorizedException('Failed to fetch GitHub user profile');
    }

    const ghUser = (await userRes.json()) as {
      id: number;
      login: string;
      name?: string;
      email?: string;
      avatar_url?: string;
    };

    let verifiedEmail = '';
    if (emailsRes.ok) {
      const emails = (await emailsRes.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const primaryVerified = emails.find((e) => e.primary && e.verified);
      const anyVerified = emails.find((e) => e.verified);
      verifiedEmail = (primaryVerified || anyVerified)?.email || '';
    }

    if (!verifiedEmail) {
      throw new UnauthorizedException(
        'GitHub account must have a verified email address',
      );
    }

    return {
      provider: 'github',
      oauthId: String(ghUser.id),
      email: verifiedEmail.trim().toLowerCase(),
      name: (ghUser.name || ghUser.login).trim(),
      avatarUrl: ghUser.avatar_url || undefined,
      githubUsername: ghUser.login.trim().toLowerCase(),
    };
  }

  private async fetchGoogleProfile(code: string): Promise<VerifiedOAuthProfile> {
    const cfg = this.getProviderConfig('google');
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code,
        redirect_uri: cfg.redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new UnauthorizedException(
        tokenJson.error_description || 'Failed to exchange Google OAuth token',
      );
    }

    const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });

    if (!userRes.ok) {
      throw new UnauthorizedException('Failed to fetch Google user profile');
    }

    const gUser = (await userRes.json()) as {
      sub: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!gUser.email || !gUser.email_verified) {
      throw new UnauthorizedException(
        'Google account must have a verified email address',
      );
    }

    return {
      provider: 'google',
      oauthId: gUser.sub,
      email: gUser.email.trim().toLowerCase(),
      name: (gUser.name || gUser.email.split('@')[0]).trim(),
      avatarUrl: gUser.picture || undefined,
    };
  }

  async getAuthSettings(): Promise<AuthSettingsSummary> {
    const doc = await this.authSettingsModel
      .findOne({ key: 'default' })
      .lean();
    return {
      allowedEmailDomains: doc?.allowedEmailDomains || [],
      defaultDomainRole: doc?.defaultDomainRole || 'operator',
    };
  }

  async updateAuthSettings(patch: {
    allowedEmailDomains?: string[];
    defaultDomainRole?: AdminRole;
  }): Promise<AuthSettingsSummary> {
    const update: Record<string, unknown> = {};

    if (patch.allowedEmailDomains !== undefined) {
      const normalized = Array.from(
        new Set(
          patch.allowedEmailDomains
            .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
            .filter(Boolean),
        ),
      );

      for (const domain of normalized) {
        if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
          throw new BadRequestException(`Invalid email domain: "${domain}"`);
        }
      }
      update.allowedEmailDomains = normalized;
    }

    if (patch.defaultDomainRole !== undefined) {
      update.defaultDomainRole = patch.defaultDomainRole;
    }

    const doc = await this.authSettingsModel
      .findOneAndUpdate(
        { key: 'default' },
        { $set: update, $setOnInsert: { key: 'default' } },
        { upsert: true, new: true },
      )
      .lean();

    return {
      allowedEmailDomains: doc?.allowedEmailDomains || [],
      defaultDomainRole: doc?.defaultDomainRole || 'operator',
    };
  }

  private async authorizeAndUpsertUser(
    profile: VerifiedOAuthProfile,
  ): Promise<AdminUserSummary> {
    const superAdminEmails = this.parseCsv('OAUTH_SUPER_ADMIN_EMAILS');
    const superAdminGithubUsers = this.parseCsv(
      'OAUTH_SUPER_ADMIN_GITHUB_USERS',
    ).map((u) => u.replace(/^@+/, ''));
    const settings = await this.getAuthSettings();

    const emailDomain = profile.email.split('@')[1] || '';
    const isEnvSuperAdmin =
      superAdminEmails.includes(profile.email) ||
      (profile.provider === 'github' &&
        Boolean(profile.githubUsername) &&
        superAdminGithubUsers.includes(profile.githubUsername!));
    const isDomainAllowed = Boolean(
      emailDomain && settings.allowedEmailDomains.includes(emailDomain),
    );

    let existing = await this.adminModel.findOne({ email: profile.email });
    if (!existing && profile.githubUsername) {
      existing = await this.adminModel.findOne({
        githubUsername: profile.githubUsername,
      });
    }

    if (existing && !existing.isActive) {
      throw new ForbiddenException(
        'Your developer account has been deactivated by a Super Admin.',
      );
    }

    if (!existing && !isEnvSuperAdmin && !isDomainAllowed) {
      this.logger.warn(
        `Rejected OAuth login (${profile.provider}) for unauthorized user: ${profile.email}`,
      );
      throw new ForbiddenException(
        'Access denied: ask a Super Admin to authorize your email or domain.',
      );
    }

    let role: AdminRole;
    if (isEnvSuperAdmin) {
      role = 'super_admin';
    } else if (existing) {
      role = existing.role;
    } else {
      const superAdminCount = await this.adminModel.countDocuments({
        role: 'super_admin',
        isActive: true,
      });
      role =
        superAdminCount === 0 ? 'super_admin' : settings.defaultDomainRole;
      if (superAdminCount === 0) {
        this.logger.log(
          `Promoted first authorized developer "${profile.email}" to super_admin`,
        );
      }
    }

    if (existing) {
      existing.email = profile.email;
      existing.name = profile.name || existing.name;
      existing.role = role;
      existing.oauthProvider = profile.provider;
      existing.oauthId = profile.oauthId;
      if (profile.avatarUrl) existing.avatarUrl = profile.avatarUrl;
      if (profile.githubUsername) {
        existing.githubUsername = profile.githubUsername;
      }
      existing.lastLoginAt = new Date();
      await existing.save();
      return this.toSummary(existing);
    }

    const created = await this.adminModel.create({
      email: profile.email,
      name: profile.name,
      role,
      isActive: true,
      oauthProvider: profile.provider,
      oauthId: profile.oauthId,
      avatarUrl: profile.avatarUrl,
      githubUsername: profile.githubUsername,
      lastLoginAt: new Date(),
    });

    return this.toSummary(created);
  }

  private toSummary(doc: AdminUserDocument): AdminUserSummary {
    const raw = doc.toObject() as AdminUser & {
      _id: { toString(): string };
      createdAt?: Date;
    };
    return {
      id: raw._id.toString(),
      email: raw.email,
      name: raw.name,
      role: raw.role,
      isActive: raw.isActive,
      avatarUrl: raw.avatarUrl,
      oauthProvider: raw.oauthProvider,
      githubUsername: raw.githubUsername,
      lastLoginAt: raw.lastLoginAt?.toISOString(),
      createdAt: raw.createdAt?.toISOString(),
    };
  }

  async getProfile(userId: string): Promise<AdminUserSummary> {
    const doc = await this.adminModel.findById(userId);
    if (!doc || !doc.isActive) {
      throw new UnauthorizedException('Admin user not found or inactive');
    }
    return this.toSummary(doc);
  }

  async listUsers(): Promise<AdminUserSummary[]> {
    const docs = await this.adminModel.find().sort({ createdAt: 1 });
    return docs.map((d) => this.toSummary(d));
  }

  async inviteUser(input: {
    email: string;
    name?: string;
    role?: AdminRole;
    githubUsername?: string;
  }): Promise<AdminUserSummary> {
    const email = input.email.trim().toLowerCase();
    if (!email) {
      throw new BadRequestException('Valid email is required');
    }

    const existing = await this.adminModel.exists({ email });
    if (existing) {
      throw new BadRequestException('Developer with this email already exists');
    }

    const created = await this.adminModel.create({
      email,
      name: input.name?.trim() || email.split('@')[0],
      role: input.role || 'operator',
      isActive: true,
      githubUsername: input.githubUsername?.trim().toLowerCase() || undefined,
    });

    return this.toSummary(created);
  }

  async updateUser(
    targetId: string,
    actorId: string,
    patch: { role?: AdminRole; isActive?: boolean; name?: string },
  ): Promise<AdminUserSummary> {
    const user = await this.adminModel.findById(targetId);
    if (!user) {
      throw new NotFoundException('Developer user not found');
    }

    if (targetId === actorId && patch.isActive === false) {
      throw new BadRequestException('You cannot deactivate your own account');
    }

    const isDemotingSuperAdmin =
      user.role === 'super_admin' &&
      (patch.role === 'operator' || patch.isActive === false);

    if (isDemotingSuperAdmin) {
      const otherSuperAdmins = await this.adminModel.countDocuments({
        _id: { $ne: user._id },
        role: 'super_admin',
        isActive: true,
      });
      if (otherSuperAdmins === 0) {
        throw new BadRequestException(
          'Cannot demote or deactivate the last active super_admin',
        );
      }
    }

    if (patch.name !== undefined && patch.name.trim()) {
      user.name = patch.name.trim();
    }
    if (patch.role !== undefined) {
      user.role = patch.role;
    }
    if (patch.isActive !== undefined) {
      user.isActive = patch.isActive;
    }

    await user.save();
    return this.toSummary(user);
  }

  async removeUser(targetId: string, actorId: string) {
    if (targetId === actorId) {
      throw new BadRequestException('You cannot delete your own account');
    }

    const user = await this.adminModel.findById(targetId);
    if (!user) {
      throw new NotFoundException('Developer user not found');
    }

    if (user.role === 'super_admin') {
      const otherSuperAdmins = await this.adminModel.countDocuments({
        _id: { $ne: user._id },
        role: 'super_admin',
        isActive: true,
      });
      if (otherSuperAdmins === 0) {
        throw new BadRequestException(
          'Cannot delete the last active super_admin',
        );
      }
    }

    await this.adminModel.deleteOne({ _id: targetId });
    return { deleted: true };
  }
}

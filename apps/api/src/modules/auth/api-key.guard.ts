import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Request } from 'express';
import { ApiKeyScope } from '@wa-gateway/shared';
import { ApiKey, ApiKeyDocument } from '../../schemas/api-key.schema';
import { sha256Hex } from '../../common/crypto.util';

export const REQUIRED_SCOPE_KEY = 'wa_gateway_required_scope';
export const RequireScope = (scope: ApiKeyScope) =>
  SetMetadata(REQUIRED_SCOPE_KEY, scope);

export interface ApiKeyContext {
  id: string;
  name: string;
  allowedSessionIds: string[];
  scopes: ApiKeyScope[];
  rateLimitPerMinute: number;
}

export interface ApiKeyRequest extends Request {
  apiKey?: ApiKeyContext;
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly rateBuckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    @InjectModel(ApiKey.name)
    private readonly apiKeyModel: Model<ApiKeyDocument>,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ApiKeyRequest>();
    const rawKey =
      (req.headers['x-api-key'] as string | undefined)?.trim() ||
      (req.headers.authorization?.startsWith('Bearer wag_')
        ? req.headers.authorization.slice(7).trim()
        : '');

    if (!rawKey) {
      throw new UnauthorizedException(
        'Missing X-API-Key header. Generate an API key in the WA Gateway dashboard.',
      );
    }

    const keyHash = sha256Hex(rawKey);
    const doc = await this.apiKeyModel.findOne({ keyHash, isActive: true });
    if (!doc) {
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    // Per-API-Key sliding window rate limit
    const now = Date.now();
    const bucketKey = doc._id.toString();
    const existing = this.rateBuckets.get(bucketKey);
    if (!existing || now > existing.resetAt) {
      this.rateBuckets.set(bucketKey, { count: 1, resetAt: now + 60_000 });
    } else if (existing.count >= (doc.rateLimitPerMinute || 60)) {
      throw new HttpException(
        'API key rate limit exceeded. Please slow down.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    } else {
      existing.count += 1;
    }

    const requiredScope = this.reflector.getAllAndOverride<ApiKeyScope>(
      REQUIRED_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredScope && !doc.scopes.includes(requiredScope)) {
      throw new ForbiddenException(
        `API key lacks required scope: ${requiredScope}`,
      );
    }

    // Touch lastUsedAt asynchronously
    void this.apiKeyModel
      .updateOne({ _id: doc._id }, { $set: { lastUsedAt: new Date() } })
      .catch(() => undefined);

    req.apiKey = {
      id: doc._id.toString(),
      name: doc.name,
      allowedSessionIds: doc.allowedSessionIds || [],
      scopes: doc.scopes || [],
      rateLimitPerMinute: doc.rateLimitPerMinute || 60,
    };

    return true;
  }
}

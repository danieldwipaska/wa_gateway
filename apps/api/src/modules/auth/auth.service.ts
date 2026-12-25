import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Model } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { AdminUser, AdminUserDocument } from '../../schemas/admin-user.schema';

export interface AdminJwtPayload {
  sub: string;
  email: string;
  name: string;
  role: 'super_admin' | 'operator';
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectModel(AdminUser.name)
    private readonly adminModel: Model<AdminUserDocument>,
    private readonly jwtService: JwtService,
  ) {}

  async onModuleInit() {
    try {
      const count = await this.adminModel.countDocuments();
      if (count === 0) {
        const email =
          process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() ||
          'admin@wa-gateway.local';
        const password =
          process.env.BOOTSTRAP_ADMIN_PASSWORD?.trim() || 'changeme123';
        const passwordHash = await bcrypt.hash(password, 12);
        await this.adminModel.create({
          email,
          name: 'Super Admin',
          passwordHash,
          role: 'super_admin',
        });
        this.logger.log(
          `Bootstrapped initial admin user: ${email} (change password in production!)`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `Could not bootstrap admin user: ${(err as Error).message}`,
      );
    }
  }

  async login(email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.adminModel.findOne({ email: normalized });
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const payload: AdminJwtPayload = {
      sub: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
    };

    const accessToken = await this.jwtService.signAsync(payload);
    return {
      accessToken,
      user: {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  async createAdmin(name: string, email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    if (!name.trim() || !normalized || password.length < 8) {
      throw new BadRequestException(
        'Name, valid email, and password (min 8 chars) are required',
      );
    }
    const existing = await this.adminModel.exists({ email: normalized });
    if (existing) {
      throw new BadRequestException('Admin with this email already exists');
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const created = await this.adminModel.create({
      name: name.trim(),
      email: normalized,
      passwordHash,
      role: 'operator',
    });
    return {
      id: created._id.toString(),
      name: created.name,
      email: created.email,
      role: created.role,
    };
  }
}

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type { AdminRole, OAuthProvider } from '@wa-gateway/shared';

export type AdminUserDocument = HydratedDocument<AdminUser>;

@Schema({ timestamps: true, collection: 'admin_users' })
export class AdminUser {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ default: 'operator', enum: ['super_admin', 'operator'] })
  role: AdminRole;

  @Prop({ default: true })
  isActive: boolean;

  @Prop({ trim: true })
  avatarUrl?: string;

  @Prop({ enum: ['github', 'google'] })
  oauthProvider?: OAuthProvider;

  @Prop({ trim: true })
  oauthId?: string;

  @Prop({ lowercase: true, trim: true })
  githubUsername?: string;

  @Prop()
  lastLoginAt?: Date;
}

export const AdminUserSchema = SchemaFactory.createForClass(AdminUser);

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type { AdminRole } from '@wa-gateway/shared';

export type AuthSettingsDocument = HydratedDocument<AuthSettings>;

@Schema({ timestamps: true, collection: 'auth_settings' })
export class AuthSettings {
  @Prop({ required: true, unique: true, default: 'default' })
  key: string;

  @Prop({ type: [String], default: [] })
  allowedEmailDomains: string[];

  @Prop({ default: 'operator', enum: ['super_admin', 'operator'] })
  defaultDomainRole: AdminRole;
}

export const AuthSettingsSchema = SchemaFactory.createForClass(AuthSettings);

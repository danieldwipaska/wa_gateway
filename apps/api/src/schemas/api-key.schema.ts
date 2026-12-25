import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { ApiKeyScope } from '@wa-gateway/shared';

export type ApiKeyDocument = HydratedDocument<ApiKey>;

@Schema({ timestamps: true, collection: 'api_keys' })
export class ApiKey {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true })
  prefix: string;

  @Prop({ required: true, unique: true, index: true })
  keyHash: string;

  // Empty array means access to all sessions; non-empty restricts to listed sessionIds
  @Prop({ type: [String], default: [] })
  allowedSessionIds: string[];

  @Prop({ type: [String], default: ['messages:send', 'messages:read'] })
  scopes: ApiKeyScope[];

  @Prop({ default: 60 })
  rateLimitPerMinute: number;

  @Prop({ default: true })
  isActive: boolean;

  @Prop()
  lastUsedAt?: Date;
}

export const ApiKeySchema = SchemaFactory.createForClass(ApiKey);

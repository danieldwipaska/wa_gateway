import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { WebhookEventType } from '@wa-gateway/shared';

export type WebhookDocument = HydratedDocument<Webhook>;

@Schema({ timestamps: true, collection: 'webhooks' })
export class Webhook {
  @Prop({ required: true, trim: true })
  name: string;

  // '*' subscribes to all sessions, or target a specific sessionId
  @Prop({ required: true, trim: true, index: true })
  sessionId: string;

  @Prop({ required: true, trim: true })
  url: string;

  @Prop({ type: [String], default: ['message.inbound', 'message.failed'] })
  events: WebhookEventType[];

  @Prop({ required: true })
  secretPrefix: string;

  @Prop({ required: true })
  secretEncrypted: string;

  @Prop({ default: true })
  isActive: boolean;
}

export const WebhookSchema = SchemaFactory.createForClass(Webhook);

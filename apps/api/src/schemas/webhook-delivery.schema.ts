import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { WebhookEventType } from '@wa-gateway/shared';

export type WebhookDeliveryDocument = HydratedDocument<WebhookDelivery>;

@Schema({ timestamps: { createdAt: true, updatedAt: false }, collection: 'webhook_deliveries' })
export class WebhookDelivery {
  @Prop({ required: true, index: true })
  webhookId: string;

  @Prop({ required: true, index: true })
  sessionId: string;

  @Prop({ required: true })
  event: WebhookEventType;

  @Prop({ required: true })
  url: string;

  @Prop({ required: true, enum: ['success', 'failed'] })
  status: 'success' | 'failed';

  @Prop()
  httpStatus?: number;

  @Prop({ default: 0 })
  durationMs: number;

  @Prop({ default: 1 })
  attempts: number;

  @Prop({ type: Object, default: {} })
  payload: Record<string, unknown>;

  @Prop({ default: '' })
  responseBody: string;

  @Prop({ default: '' })
  error: string;

  @Prop({ type: Date, default: Date.now, expires: 2592000 }) // 30-day TTL
  createdAt: Date;
}

export const WebhookDeliverySchema = SchemaFactory.createForClass(WebhookDelivery);

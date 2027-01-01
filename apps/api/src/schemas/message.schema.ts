import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import {
  MessageDirection,
  MessageLane,
  MessageStatus,
  MessageType,
} from '@wa-gateway/shared';

export type MessageDocument = HydratedDocument<Message>;

@Schema({ timestamps: true, collection: 'messages' })
export class Message {
  @Prop({ required: true, unique: true, index: true })
  messageId: string;

  @Prop({ required: true, index: true })
  sessionId: string;

  @Prop({ index: true })
  apiKeyId?: string;

  @Prop({ required: true, enum: ['outbound', 'inbound'], default: 'outbound' })
  direction: MessageDirection;

  @Prop({
    required: true,
    enum: ['otp', 'transactional', 'broadcast'],
    default: 'transactional',
  })
  lane: MessageLane;

  @Prop({
    required: true,
    enum: ['text', 'image', 'document', 'template'],
    default: 'text',
  })
  type: MessageType;

  @Prop({ required: true, index: true })
  to: string;

  @Prop({ default: '' })
  from: string;

  @Prop({ index: true })
  idempotencyKey?: string;

  @Prop({
    required: true,
    enum: ['queued', 'processing', 'sent', 'delivered', 'read', 'failed', 'expired'],
    default: 'queued',
    index: true,
  })
  status: MessageStatus;

  @Prop({ default: '' })
  providerMessageId: string;

  @Prop({ type: Object, default: {} })
  payload: Record<string, unknown>;

  @Prop({ default: '' })
  error: string;

  @Prop({ default: 0 })
  attempts: number;

  @Prop()
  expiresAt?: Date;

  @Prop({ type: Date, default: Date.now, expires: 2592000 }) // 30-day TTL
  createdAt: Date;
}

export const MessageSchema = SchemaFactory.createForClass(Message);
MessageSchema.index({ sessionId: 1, createdAt: -1 });
MessageSchema.index({ status: 1, createdAt: -1 });
MessageSchema.index({ sessionId: 1, direction: 1, providerMessageId: 1 });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import {
  AntiBanConfig,
  DEFAULT_ANTI_BAN_CONFIG,
  SessionEngine,
  SessionStatus,
} from '@wa-gateway/shared';

export type SessionDocument = HydratedDocument<Session>;

@Schema({ timestamps: true, collection: 'sessions' })
export class Session {
  @Prop({ required: true, unique: true, trim: true, index: true })
  sessionId: string;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, enum: ['baileys', 'meta_cloud'], default: 'baileys' })
  engine: SessionEngine;

  @Prop({
    required: true,
    enum: [
      'stopped',
      'initializing',
      'qr_ready',
      'pairing_code',
      'connected',
      'disconnected',
      'error',
    ],
    default: 'stopped',
  })
  status: SessionStatus;

  @Prop({ default: '' })
  phoneNumber: string;

  @Prop({ default: '' })
  lastError: string;

  @Prop({ default: false })
  autoStart: boolean;

  // Meta Official WhatsApp Business Cloud API credentials (accessToken encrypted at rest)
  @Prop({ default: '' })
  metaPhoneNumberId: string;

  @Prop({ default: '' })
  metaWabaId: string;

  @Prop({ default: '' })
  metaAccessTokenEncrypted: string;

  @Prop({
    type: Object,
    default: () => ({ ...DEFAULT_ANTI_BAN_CONFIG }),
  })
  antiBan: AntiBanConfig;

  @Prop({
    type: Object,
    default: () => ({
      sentCount: 0,
      failedCount: 0,
      inboundCount: 0,
      lastActivityAt: undefined,
    }),
  })
  stats: {
    sentCount: number;
    failedCount: number;
    inboundCount: number;
    lastActivityAt?: Date;
  };
}

export const SessionSchema = SchemaFactory.createForClass(Session);

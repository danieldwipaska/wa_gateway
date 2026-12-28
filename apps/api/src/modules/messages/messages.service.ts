import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { Model } from 'mongoose';
import {
  LANE_PRIORITY,
  MessageLane,
  MessageType,
} from '@wa-gateway/shared';
import { Message, MessageDocument } from '../../schemas/message.schema';
import { OUTBOUND_QUEUE } from '../../common/queues.constants';
import { normalizePhoneNumber } from '../../common/phone.util';
import { SessionsService } from '../sessions/sessions.service';
import { ApiKeyContext } from '../auth/api-key.guard';

export interface EnqueueMessageInput {
  sessionId: string;
  to: string;
  type: MessageType;
  lane?: MessageLane;
  text?: string;
  mediaUrl?: string;
  mediaBase64?: string;
  mimetype?: string;
  filename?: string;
  caption?: string;
  templateName?: string;
  templateLanguage?: string;
  templateComponents?: Record<string, unknown>[];
  buttons?: { id: string; text: string; description?: string }[];
  footer?: string;
  disableLinkPreview?: boolean;
  delayMs?: number;
  idempotencyKey?: string;
}

export interface OutboundJobData {
  messageId: string;
}

@Injectable()
export class MessagesService {
  constructor(
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
    @InjectQueue(OUTBOUND_QUEUE)
    private readonly outboundQueue: Queue<OutboundJobData>,
    private readonly sessionsService: SessionsService,
  ) {}

  async enqueueMessage(
    input: EnqueueMessageInput,
    apiKey?: ApiKeyContext,
  ) {
    if (
      apiKey &&
      apiKey.allowedSessionIds.length > 0 &&
      !apiKey.allowedSessionIds.includes(input.sessionId)
    ) {
      throw new ForbiddenException(
        `API key is not authorized for session "${input.sessionId}"`,
      );
    }

    const session = await this.sessionsService.getBySessionId(input.sessionId);
    const normalizedTo = normalizePhoneNumber(input.to);
    if (!normalizedTo) {
      throw new BadRequestException('Invalid recipient phone number ("to")');
    }

    // Idempotency check
    if (input.idempotencyKey?.trim()) {
      const existing = await this.messageModel
        .findOne({
          sessionId: input.sessionId,
          idempotencyKey: input.idempotencyKey.trim(),
        })
        .lean();
      if (existing) {
        return {
          messageId: existing.messageId,
          status: existing.status,
          idempotentReplay: true,
        };
      }
    }

    const lane: MessageLane = input.lane || 'transactional';
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    const expiresAt =
      lane === 'otp'
        ? new Date(Date.now() + (session.antiBan?.otpTtlSeconds || 120) * 1000)
        : undefined;

    await this.messageModel.create({
      messageId,
      sessionId: input.sessionId,
      apiKeyId: apiKey?.id,
      direction: 'outbound',
      lane,
      type: input.type,
      to: normalizedTo,
      idempotencyKey: input.idempotencyKey?.trim() || undefined,
      status: 'queued',
      payload: {
        text: input.text,
        mediaUrl: input.mediaUrl,
        hasMediaBase64: Boolean(input.mediaBase64),
        mediaBase64: input.mediaBase64,
        mimetype: input.mimetype,
        filename: input.filename,
        caption: input.caption,
        templateName: input.templateName,
        templateLanguage: input.templateLanguage,
        templateComponents: input.templateComponents,
        buttons: input.buttons,
        footer: input.footer,
        disableLinkPreview: input.disableLinkPreview,
      },
      expiresAt,
    });

    await this.outboundQueue.add(
      `send:${lane}`,
      { messageId },
      {
        priority: LANE_PRIORITY[lane],
        delay: Math.max(0, input.delayMs || 0),
        attempts: lane === 'otp' ? 2 : 4,
        backoff: { type: 'exponential', delay: lane === 'otp' ? 1500 : 4000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    );

    return {
      messageId,
      sessionId: input.sessionId,
      lane,
      status: 'queued',
      expiresAt: expiresAt?.toISOString(),
    };
  }

  async getByMessageId(messageId: string) {
    const doc = await this.messageModel.findOne({ messageId }).lean();
    if (!doc) throw new NotFoundException(`Message "${messageId}" not found`);
    return doc;
  }

  async list(filters: {
    sessionId?: string;
    status?: string;
    lane?: string;
    search?: string;
    limit?: number;
  }) {
    const query: Record<string, unknown> = {};
    if (filters.sessionId) query.sessionId = filters.sessionId;
    if (filters.status) query.status = filters.status;
    if (filters.lane) query.lane = filters.lane;
    if (filters.search?.trim()) {
      const escaped = filters.search
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      query.$or = [
        { messageId: regex },
        { to: regex },
        { from: regex },
        { idempotencyKey: regex },
      ];
    }

    const docs = await this.messageModel
      .find(query)
      .select('-payload.mediaBase64')
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(filters.limit || 50, 1), 200))
      .lean();
    return docs;
  }

  async retryMessage(messageId: string) {
    const doc = await this.messageModel.findOne({ messageId });
    if (!doc) throw new NotFoundException(`Message "${messageId}" not found`);

    doc.status = 'queued';
    doc.error = '';
    if (doc.lane === 'otp') {
      doc.expiresAt = new Date(Date.now() + 120_000);
    }
    await doc.save();

    await this.outboundQueue.add(
      `retry:${doc.lane}`,
      { messageId: doc.messageId },
      {
        priority: LANE_PRIORITY[doc.lane],
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
      },
    );

    return { messageId: doc.messageId, status: 'queued' };
  }
}

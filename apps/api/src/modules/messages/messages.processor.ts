import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Job } from 'bullmq';
import { Model } from 'mongoose';
import { OUTBOUND_QUEUE } from '../../common/queues.constants';
import { Message, MessageDocument } from '../../schemas/message.schema';
import { Session, SessionDocument } from '../../schemas/session.schema';
import { SessionsService } from '../sessions/sessions.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { EventsGateway } from '../events/events.gateway';
import { OutboundJobData } from './messages.service';

@Processor(OUTBOUND_QUEUE, { concurrency: 5 })
export class MessagesProcessor extends WorkerHost {
  private readonly logger = new Logger(MessagesProcessor.name);
  private readonly sessionWindowCounters = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor(
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    private readonly sessionsService: SessionsService,
    private readonly webhooksService: WebhooksService,
    private readonly eventsGateway: EventsGateway,
  ) {
    super();
  }

  async process(job: Job<OutboundJobData>): Promise<void> {
    const { messageId } = job.data;
    const msg = await this.messageModel.findOne({ messageId });
    if (!msg) return;

    // 1. OTP Expiry Guard
    if (msg.expiresAt && Date.now() > msg.expiresAt.getTime()) {
      msg.status = 'expired';
      msg.error = 'Message expired before delivery (OTP TTL exceeded)';
      await msg.save();
      this.eventsGateway.emitMessageUpdate({ messageId, status: 'expired' });
      await this.webhooksService.dispatchEvent(msg.sessionId, 'message.failed', {
        messageId,
        to: msg.to,
        status: 'expired',
        error: msg.error,
      });
      return;
    }

    // 2. Per-Session Anti-Ban Rate Limiter
    const session = await this.sessionsService.getBySessionId(msg.sessionId);
    const maxPerMin = session.antiBan?.maxMessagesPerMinute || 20;
    const now = Date.now();
    const bucket = this.sessionWindowCounters.get(msg.sessionId);
    if (!bucket || now > bucket.resetAt) {
      this.sessionWindowCounters.set(msg.sessionId, {
        count: 1,
        resetAt: now + 60_000,
      });
    } else if (bucket.count >= maxPerMin) {
      const waitMs = Math.min(Math.max(1000, bucket.resetAt - now), 10_000);
      await new Promise((r) => setTimeout(r, waitMs));
      this.sessionWindowCounters.set(msg.sessionId, {
        count: 1,
        resetAt: Date.now() + 60_000,
      });
    } else {
      bucket.count += 1;
    }

    msg.status = 'processing';
    msg.attempts = job.attemptsMade + 1;
    await msg.save();

    try {
      const payload = (msg.payload || {}) as Record<string, unknown>;
      const result = await this.sessionsService.sendThroughSession(
        msg.sessionId,
        {
          to: msg.to,
          type: msg.type,
          text: payload.text as string | undefined,
          mediaUrl: payload.mediaUrl as string | undefined,
          mediaBase64: payload.mediaBase64 as string | undefined,
          mimetype: payload.mimetype as string | undefined,
          filename: payload.filename as string | undefined,
          caption: payload.caption as string | undefined,
          templateName: payload.templateName as string | undefined,
          templateLanguage: payload.templateLanguage as string | undefined,
          templateComponents: payload.templateComponents as
            | Record<string, unknown>[]
            | undefined,
          buttons: payload.buttons as
            | { id: string; text: string; description?: string }[]
            | undefined,
          footer: payload.footer as string | undefined,
          disableLinkPreview: payload.disableLinkPreview as boolean | undefined,
        },
      );

      msg.status = 'sent';
      msg.providerMessageId = result.providerMessageId;
      msg.error = '';
      await msg.save();

      await this.sessionModel.updateOne(
        { sessionId: msg.sessionId },
        {
          $inc: { 'stats.sentCount': 1 },
          $set: { 'stats.lastActivityAt': new Date() },
        },
      );

      this.eventsGateway.emitMessageUpdate({
        messageId,
        sessionId: msg.sessionId,
        status: 'sent',
        providerMessageId: result.providerMessageId,
      });

      await this.webhooksService.dispatchEvent(msg.sessionId, 'message.sent', {
        messageId,
        to: msg.to,
        providerMessageId: result.providerMessageId,
        lane: msg.lane,
      });
    } catch (err) {
      const errorMsg = (err as Error).message || 'Failed to deliver message';
      const maxAttempts = job.opts.attempts || 1;
      const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

      msg.error = errorMsg;
      if (isFinalAttempt) {
        msg.status = 'failed';
      }
      await msg.save();

      if (isFinalAttempt) {
        await this.sessionModel.updateOne(
          { sessionId: msg.sessionId },
          { $inc: { 'stats.failedCount': 1 } },
        );
        this.eventsGateway.emitMessageUpdate({
          messageId,
          sessionId: msg.sessionId,
          status: 'failed',
          error: errorMsg,
        });
        await this.webhooksService.dispatchEvent(
          msg.sessionId,
          'message.failed',
          {
            messageId,
            to: msg.to,
            error: errorMsg,
            attempts: job.attemptsMade + 1,
          },
        );
      }

      this.logger.warn(
        `Message ${messageId} (${msg.sessionId}) attempt ${job.attemptsMade + 1} failed: ${errorMsg}`,
      );
      throw err;
    }
  }
}

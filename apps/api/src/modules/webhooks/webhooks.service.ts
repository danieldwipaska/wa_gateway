import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectModel } from '@nestjs/mongoose';
import { Queue } from 'bullmq';
import { Model } from 'mongoose';
import { ALL_WEBHOOK_EVENTS, WebhookEventType } from '@wa-gateway/shared';
import { Webhook, WebhookDocument } from '../../schemas/webhook.schema';
import {
  WebhookDelivery,
  WebhookDeliveryDocument,
} from '../../schemas/webhook-delivery.schema';
import {
  encryptSecret,
  generatePrefixedToken,
} from '../../common/crypto.util';
import { WEBHOOK_QUEUE } from '../../common/queues.constants';

export interface WebhookJobData {
  webhookId: string;
  sessionId: string;
  event: WebhookEventType;
  payload: Record<string, unknown>;
}

@Injectable()
export class WebhooksService {
  constructor(
    @InjectModel(Webhook.name)
    private readonly webhookModel: Model<WebhookDocument>,
    @InjectModel(WebhookDelivery.name)
    private readonly deliveryModel: Model<WebhookDeliveryDocument>,
    @InjectQueue(WEBHOOK_QUEUE)
    private readonly webhookQueue: Queue<WebhookJobData>,
  ) {}

  async list() {
    return this.webhookModel
      .find()
      .select('-secretEncrypted')
      .sort({ createdAt: -1 })
      .lean();
  }

  async create(input: {
    name: string;
    sessionId: string;
    url: string;
    events?: WebhookEventType[];
  }) {
    const rawSecret = generatePrefixedToken('whsec_', 24);
    const validEvents = (
      input.events || ['message.inbound', 'message.failed']
    ).filter((e): e is WebhookEventType => ALL_WEBHOOK_EVENTS.includes(e));

    const doc = await this.webhookModel.create({
      name: input.name.trim(),
      sessionId: input.sessionId.trim() || '*',
      url: input.url.trim(),
      events: validEvents.length ? validEvents : ['message.inbound'],
      secretPrefix: rawSecret.slice(0, 12),
      secretEncrypted: encryptSecret(rawSecret),
      isActive: true,
    });

    const sanitized = doc.toObject() as unknown as Record<string, unknown>;
    delete sanitized.secretEncrypted;

    return {
      webhook: sanitized,
      signingSecret: rawSecret,
    };
  }

  async toggleActive(id: string, isActive: boolean) {
    const updated = await this.webhookModel
      .findByIdAndUpdate(id, { $set: { isActive } }, { new: true })
      .select('-secretEncrypted')
      .lean();
    if (!updated) throw new NotFoundException('Webhook not found');
    return updated;
  }

  async remove(id: string) {
    const res = await this.webhookModel.deleteOne({ _id: id });
    if (res.deletedCount === 0) throw new NotFoundException('Webhook not found');
    return { deleted: true };
  }

  async dispatchEvent(
    sessionId: string,
    event: WebhookEventType,
    payload: Record<string, unknown>,
  ) {
    const targets = await this.webhookModel
      .find({
        isActive: true,
        sessionId: { $in: [sessionId, '*'] },
        events: event,
      })
      .select('_id')
      .lean();

    for (const target of targets) {
      await this.webhookQueue.add(
        event,
        {
          webhookId: target._id.toString(),
          sessionId,
          event,
          payload,
        },
        {
          attempts: 4,
          backoff: { type: 'exponential', delay: 3000 },
          removeOnComplete: 500,
          removeOnFail: 500,
        },
      );
    }
  }

  async sendTest(id: string) {
    const webhook = await this.webhookModel.findById(id).lean();
    if (!webhook) throw new NotFoundException('Webhook not found');

    await this.webhookQueue.add(
      'webhook.test',
      {
        webhookId: webhook._id.toString(),
        sessionId: webhook.sessionId,
        event: 'session.status',
        payload: {
          test: true,
          message: 'WA Gateway test webhook event',
          sessionId: webhook.sessionId,
          timestamp: new Date().toISOString(),
        },
      },
      {
        attempts: 1,
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    );

    return { queued: true };
  }

  async listDeliveries(limit = 50) {
    return this.deliveryModel
      .find()
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 200))
      .lean();
  }

  async replayDelivery(deliveryId: string) {
    const delivery = await this.deliveryModel.findById(deliveryId).lean();
    if (!delivery) throw new NotFoundException('Delivery record not found');

    await this.webhookQueue.add(
      delivery.event,
      {
        webhookId: delivery.webhookId,
        sessionId: delivery.sessionId,
        event: delivery.event,
        payload: delivery.payload,
      },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
      },
    );

    return { replayed: true };
  }
}

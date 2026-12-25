import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Job } from 'bullmq';
import { Model } from 'mongoose';
import { WEBHOOK_QUEUE } from '../../common/queues.constants';
import { decryptSecret, signWebhookPayload } from '../../common/crypto.util';
import { Webhook, WebhookDocument } from '../../schemas/webhook.schema';
import {
  WebhookDelivery,
  WebhookDeliveryDocument,
} from '../../schemas/webhook-delivery.schema';
import { WebhookJobData } from './webhooks.service';

@Processor(WEBHOOK_QUEUE, { concurrency: 5 })
export class WebhooksProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhooksProcessor.name);

  constructor(
    @InjectModel(Webhook.name)
    private readonly webhookModel: Model<WebhookDocument>,
    @InjectModel(WebhookDelivery.name)
    private readonly deliveryModel: Model<WebhookDeliveryDocument>,
  ) {
    super();
  }

  async process(job: Job<WebhookJobData>): Promise<void> {
    const { webhookId, sessionId, event, payload } = job.data;
    const webhook = await this.webhookModel.findById(webhookId).lean();
    if (!webhook || !webhook.isActive) return;

    const secret = decryptSecret(webhook.secretEncrypted);
    const timestampSec = Math.floor(Date.now() / 1000);
    const bodyObj = {
      id: job.id,
      event,
      sessionId,
      timestamp: new Date().toISOString(),
      data: payload,
    };
    const rawBody = JSON.stringify(bodyObj);
    const signature = signWebhookPayload(rawBody, secret, timestampSec);

    const start = Date.now();
    try {
      const response = await fetch(webhook.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WA-Event': event,
          'X-WA-Signature-256': signature,
          'User-Agent': 'WA-Gateway-Webhook/1.0',
        },
        body: rawBody,
        signal: AbortSignal.timeout(10_000),
      });

      const durationMs = Date.now() - start;
      const responseText = (await response.text().catch(() => '')).slice(0, 500);

      await this.deliveryModel.create({
        webhookId,
        sessionId,
        event,
        url: webhook.url,
        status: response.ok ? 'success' : 'failed',
        httpStatus: response.status,
        durationMs,
        attempts: job.attemptsMade + 1,
        payload: bodyObj,
        responseBody: responseText,
        error: response.ok ? '' : `HTTP ${response.status}`,
      });

      if (!response.ok) {
        throw new Error(`Webhook target returned HTTP ${response.status}`);
      }
    } catch (err) {
      const durationMs = Date.now() - start;
      const errorMessage = (err as Error).message || 'Webhook delivery failed';

      if (!errorMessage.startsWith('Webhook target returned HTTP')) {
        await this.deliveryModel.create({
          webhookId,
          sessionId,
          event,
          url: webhook.url,
          status: 'failed',
          durationMs,
          attempts: job.attemptsMade + 1,
          payload: bodyObj,
          error: errorMessage,
        });
      }

      this.logger.warn(
        `Webhook ${webhook.name} (${event}) attempt ${job.attemptsMade + 1} failed: ${errorMessage}`,
      );
      throw err;
    }
  }
}

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  AntiBanConfig,
  DEFAULT_ANTI_BAN_CONFIG,
  SessionEngine,
  SessionStatus,
  SessionSummary,
} from '@wa-gateway/shared';
import { Session, SessionDocument } from '../../schemas/session.schema';
import { Message, MessageDocument } from '../../schemas/message.schema';
import { decryptSecret, encryptSecret } from '../../common/crypto.util';
import { EventsGateway } from '../events/events.gateway';
import { WebhooksService } from '../webhooks/webhooks.service';
import { WebstringService } from '../webstring/webstring.service';
import { BaileysAdapter } from './providers/baileys.adapter';
import { MetaCloudAdapter } from './providers/meta-cloud.adapter';
import {
  WhatsAppSendInput,
  WhatsAppSendResult,
} from './providers/whatsapp-provider.interface';

export interface CreateSessionInput {
  sessionId: string;
  name: string;
  engine: SessionEngine;
  metaPhoneNumberId?: string;
  metaWabaId?: string;
  metaAccessToken?: string;
  antiBan?: Partial<AntiBanConfig>;
}

@Injectable()
export class SessionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SessionsService.name);
  private readonly inFlightInboundKeys = new Set<string>();

  constructor(
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
    private readonly baileysAdapter: BaileysAdapter,
    private readonly metaCloudAdapter: MetaCloudAdapter,
    private readonly eventsGateway: EventsGateway,
    private readonly webhooksService: WebhooksService,
    private readonly webstringService: WebstringService,
  ) {}

  async onModuleInit() {
    this.baileysAdapter.registerCallbacks({
      onStatusChange: async (sessionId, status, extra) => {
        const update: Record<string, unknown> = { status };
        if (extra?.phoneNumber !== undefined && extra.phoneNumber) {
          update.phoneNumber = extra.phoneNumber;
        }
        if (extra?.lastError !== undefined) {
          update.lastError = extra.lastError;
        }

        await this.sessionModel
          .updateOne({ sessionId }, { $set: update })
          .catch(() => undefined);

        this.eventsGateway.emitSessionUpdate({
          sessionId,
          status,
          qrCodeDataUrl: extra?.qrCodeDataUrl,
          pairingCode: extra?.pairingCode,
          phoneNumber: extra?.phoneNumber,
          lastError: extra?.lastError,
        });

        await this.webhooksService.dispatchEvent(sessionId, 'session.status', {
          sessionId,
          status,
          phoneNumber: extra?.phoneNumber || '',
          lastError: extra?.lastError || '',
          authExpired: Boolean(extra?.authExpired),
          disconnectCode: extra?.disconnectCode ?? null,
        });

        await this.webstringService
          .handleSessionStatusChange({
            sessionId,
            status,
            lastError: extra?.lastError || '',
            authExpired: Boolean(extra?.authExpired),
            disconnectCode: extra?.disconnectCode,
          })
          .catch(() => undefined);
      },
      onInboundMessage: async (sessionId, data) => {
        const providerMsgId = String(data.messageId || '').trim();
        const dedupeKey = providerMsgId ? `${sessionId}:${providerMsgId}` : '';

        if (dedupeKey) {
          if (this.inFlightInboundKeys.has(dedupeKey)) {
            this.logger.debug(
              `Duplicate in-flight inbound message ${providerMsgId} ignored for ${sessionId}`,
            );
            return;
          }
          this.inFlightInboundKeys.add(dedupeKey);
        }

        try {
          if (providerMsgId) {
            const alreadyRecorded = await this.messageModel.exists({
              sessionId,
              direction: 'inbound',
              providerMessageId: providerMsgId,
            });
            if (alreadyRecorded) {
              this.logger.debug(
                `Duplicate inbound message ${providerMsgId} already exists in DB for ${sessionId}`,
              );
              return;
            }
          }

          const messageId = `in_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          await this.messageModel.create({
            messageId,
            sessionId,
            direction: 'inbound',
            lane: 'transactional',
            type: 'text',
            to: sessionId,
            from: data.from,
            status: 'delivered',
            providerMessageId: providerMsgId,
            payload: data,
          });

          await this.sessionModel.updateOne(
            { sessionId },
            {
              $inc: { 'stats.inboundCount': 1 },
              $set: { 'stats.lastActivityAt': new Date() },
            },
          );

          await this.webhooksService.dispatchEvent(sessionId, 'message.inbound', {
            ...data,
            providerMessageId: providerMsgId,
            messageId,
          });
        } finally {
          if (dedupeKey) {
            this.inFlightInboundKeys.delete(dedupeKey);
          }
        }
      },
      onMessageStatus: async (sessionId, data) => {
        await this.messageModel.updateOne(
          { sessionId, providerMessageId: data.providerMessageId },
          { $set: { status: data.status } },
        );
        const event =
          data.status === 'read' ? 'message.read' : 'message.delivered';
        await this.webhooksService.dispatchEvent(sessionId, event, {
          providerMessageId: data.providerMessageId,
          status: data.status,
        });
      },
    });

    // Auto-start Baileys sessions marked with autoStart
    try {
      const autoStartSessions = await this.sessionModel
        .find({ engine: 'baileys', autoStart: true })
        .select('sessionId')
        .lean();
      for (const s of autoStartSessions) {
        void this.baileysAdapter.startSession(s.sessionId).catch((err) => {
          this.logger.warn(
            `Auto-start failed for session ${s.sessionId}: ${(err as Error).message}`,
          );
        });
      }
    } catch (err) {
      this.logger.warn(`Auto-start check skipped: ${(err as Error).message}`);
    }
  }

  async onModuleDestroy() {
    await this.baileysAdapter.stopAll();
  }

  private toSummary(doc: SessionDocument | Record<string, unknown>): SessionSummary {
    const raw = (
      typeof (doc as SessionDocument).toObject === 'function'
        ? (doc as SessionDocument).toObject()
        : doc
    ) as unknown as Record<string, unknown>;
    const sessionId = String(raw.sessionId || '');
    const engine = raw.engine as SessionEngine;
    const runtime =
      engine === 'baileys'
        ? this.baileysAdapter.getRuntimeInfo(sessionId)
        : null;

    return {
      _id: String(raw._id),
      sessionId,
      name: String(raw.name || sessionId),
      engine,
      status:
        engine === 'baileys' && runtime && runtime.status !== 'stopped'
          ? runtime.status
          : (raw.status as SessionStatus),
      phoneNumber: String(raw.phoneNumber || ''),
      qrCodeDataUrl: runtime?.qrCodeDataUrl || '',
      pairingCode: runtime?.pairingCode || '',
      lastError: String(raw.lastError || ''),
      metaPhoneNumberId: String(raw.metaPhoneNumberId || ''),
      metaWabaId: String(raw.metaWabaId || ''),
      hasMetaAccessToken: Boolean(raw.metaAccessTokenEncrypted),
      antiBan: {
        ...DEFAULT_ANTI_BAN_CONFIG,
        ...((raw.antiBan as Partial<AntiBanConfig>) || {}),
      },
      stats: {
        sentCount: Number((raw.stats as { sentCount?: number })?.sentCount || 0),
        failedCount: Number((raw.stats as { failedCount?: number })?.failedCount || 0),
        inboundCount: Number((raw.stats as { inboundCount?: number })?.inboundCount || 0),
        lastActivityAt: (raw.stats as { lastActivityAt?: Date })?.lastActivityAt
          ? new Date(
              (raw.stats as { lastActivityAt?: Date }).lastActivityAt as Date,
            ).toISOString()
          : undefined,
      },
      createdAt: raw.createdAt
        ? new Date(raw.createdAt as Date).toISOString()
        : new Date().toISOString(),
      updatedAt: raw.updatedAt
        ? new Date(raw.updatedAt as Date).toISOString()
        : new Date().toISOString(),
    };
  }

  async list(): Promise<SessionSummary[]> {
    const docs = await this.sessionModel.find().sort({ createdAt: -1 }).lean();
    return docs.map((d) => this.toSummary(d));
  }

  async getBySessionId(sessionId: string): Promise<SessionSummary> {
    const doc = await this.sessionModel.findOne({ sessionId }).lean();
    if (!doc) throw new NotFoundException(`Session "${sessionId}" not found`);
    return this.toSummary(doc);
  }

  async getDocumentBySessionId(sessionId: string): Promise<SessionDocument> {
    const doc = await this.sessionModel.findOne({ sessionId });
    if (!doc) throw new NotFoundException(`Session "${sessionId}" not found`);
    return doc;
  }

  async create(input: CreateSessionInput): Promise<SessionSummary> {
    const cleanId = input.sessionId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-');
    if (!cleanId || cleanId.length < 2) {
      throw new BadRequestException(
        'sessionId must be at least 2 alphanumeric/dash/underscore characters',
      );
    }

    const exists = await this.sessionModel.exists({ sessionId: cleanId });
    if (exists) {
      throw new BadRequestException(`Session "${cleanId}" already exists`);
    }

    const isMeta = input.engine === 'meta_cloud';
    const doc = await this.sessionModel.create({
      sessionId: cleanId,
      name: input.name.trim() || cleanId,
      engine: input.engine,
      status: isMeta && input.metaAccessToken && input.metaPhoneNumberId ? 'connected' : 'stopped',
      metaPhoneNumberId: input.metaPhoneNumberId?.trim() || '',
      metaWabaId: input.metaWabaId?.trim() || '',
      metaAccessTokenEncrypted: input.metaAccessToken?.trim()
        ? encryptSecret(input.metaAccessToken.trim())
        : '',
      antiBan: {
        ...DEFAULT_ANTI_BAN_CONFIG,
        ...(input.antiBan || {}),
      },
    });

    return this.toSummary(doc);
  }

  async update(
    sessionId: string,
    input: {
      name?: string;
      metaPhoneNumberId?: string;
      metaWabaId?: string;
      metaAccessToken?: string;
      antiBan?: Partial<AntiBanConfig>;
    },
  ): Promise<SessionSummary> {
    const doc = await this.getDocumentBySessionId(sessionId);

    if (input.name?.trim()) doc.name = input.name.trim();
    if (input.metaPhoneNumberId !== undefined) {
      doc.metaPhoneNumberId = input.metaPhoneNumberId.trim();
    }
    if (input.metaWabaId !== undefined) {
      doc.metaWabaId = input.metaWabaId.trim();
    }
    if (input.metaAccessToken?.trim()) {
      doc.metaAccessTokenEncrypted = encryptSecret(input.metaAccessToken.trim());
    }
    if (input.antiBan) {
      doc.antiBan = {
        ...DEFAULT_ANTI_BAN_CONFIG,
        ...(doc.antiBan || {}),
        ...input.antiBan,
      };
    }

    await doc.save();
    return this.toSummary(doc);
  }

  async remove(sessionId: string) {
    const doc = await this.getDocumentBySessionId(sessionId);
    if (doc.engine === 'baileys') {
      await this.baileysAdapter.resetAuth(sessionId);
    }
    await this.sessionModel.deleteOne({ _id: doc._id });
    return { deleted: true };
  }

  async start(sessionId: string): Promise<SessionSummary> {
    const doc = await this.getDocumentBySessionId(sessionId);
    if (doc.engine === 'meta_cloud') {
      const info = await this.testMetaConnection(sessionId);
      doc.status = 'connected';
      doc.phoneNumber = info.displayPhoneNumber;
      doc.lastError = '';
      await doc.save();
      return this.toSummary(doc);
    }

    doc.autoStart = true;
    await doc.save();
    await this.baileysAdapter.startSession(sessionId);
    return this.getBySessionId(sessionId);
  }

  async stop(sessionId: string): Promise<SessionSummary> {
    const doc = await this.getDocumentBySessionId(sessionId);
    if (doc.engine === 'baileys') {
      doc.autoStart = false;
      await doc.save();
      await this.baileysAdapter.stopSession(sessionId);
    } else {
      doc.status = 'stopped';
      await doc.save();
    }
    return this.getBySessionId(sessionId);
  }

  async resetAuth(sessionId: string): Promise<SessionSummary> {
    const doc = await this.getDocumentBySessionId(sessionId);
    if (doc.engine !== 'baileys') {
      throw new BadRequestException('Auth reset is only applicable to Baileys sessions');
    }
    await this.baileysAdapter.resetAuth(sessionId);
    await this.baileysAdapter.startSession(sessionId);
    return this.getBySessionId(sessionId);
  }

  async requestPairingCode(sessionId: string, phoneNumber: string) {
    const doc = await this.getDocumentBySessionId(sessionId);
    if (doc.engine !== 'baileys') {
      throw new BadRequestException('Pairing code is only supported for Baileys sessions');
    }
    const code = await this.baileysAdapter.requestPairingCode(
      sessionId,
      phoneNumber,
    );
    return { sessionId, pairingCode: code };
  }

  async testMetaConnection(sessionId: string) {
    const doc = await this.getDocumentBySessionId(sessionId);
    if (doc.engine !== 'meta_cloud') {
      throw new BadRequestException('Session is not configured for Meta Cloud API');
    }
    const token = decryptSecret(doc.metaAccessTokenEncrypted);
    const result = await this.metaCloudAdapter.testConnection({
      phoneNumberId: doc.metaPhoneNumberId,
      accessToken: token,
    });
    doc.status = 'connected';
    doc.phoneNumber = result.displayPhoneNumber;
    doc.lastError = '';
    await doc.save();
    return result;
  }

  async sendThroughSession(
    sessionId: string,
    input: WhatsAppSendInput,
  ): Promise<WhatsAppSendResult> {
    const doc = await this.getDocumentBySessionId(sessionId);
    if (doc.engine === 'meta_cloud') {
      const accessToken = decryptSecret(doc.metaAccessTokenEncrypted);
      return this.metaCloudAdapter.sendMessage(
        { phoneNumberId: doc.metaPhoneNumberId, accessToken },
        input,
      );
    }

    return this.baileysAdapter.sendMessage(sessionId, {
      ...input,
      antiBan: {
        ...DEFAULT_ANTI_BAN_CONFIG,
        ...(doc.antiBan || {}),
      },
    });
  }

  // Handles incoming Official Meta Cloud API webhook payload
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async handleMetaWebhook(body: any): Promise<void> {
    const entries = Array.isArray(body?.entry) ? body.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        const phoneNumberId: string | undefined = value?.metadata?.phone_number_id;
        if (!phoneNumberId) continue;

        const session = await this.sessionModel
          .findOne({ engine: 'meta_cloud', metaPhoneNumberId: phoneNumberId })
          .lean();
        if (!session) continue;

        const messages = Array.isArray(value?.messages) ? value.messages : [];
        for (const msg of messages) {
          const messageId = `in_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const inboundData = {
            from: msg.from || '',
            messageId: msg.id || '',
            type: msg.type || 'text',
            text: msg.text?.body || msg.image?.caption || msg.document?.caption || '',
            timestamp: new Date().toISOString(),
          };
          await this.messageModel.create({
            messageId,
            sessionId: session.sessionId,
            direction: 'inbound',
            lane: 'transactional',
            type: 'text',
            to: session.sessionId,
            from: inboundData.from,
            status: 'delivered',
            providerMessageId: inboundData.messageId,
            payload: inboundData,
          });
          await this.webhooksService.dispatchEvent(
            session.sessionId,
            'message.inbound',
            {
              ...inboundData,
              providerMessageId: inboundData.messageId,
              messageId,
            },
          );
        }

        const statuses = Array.isArray(value?.statuses) ? value.statuses : [];
        for (const st of statuses) {
          if (!st.id || !st.status) continue;
          if (['sent', 'delivered', 'read', 'failed'].includes(st.status)) {
            await this.messageModel.updateOne(
              { sessionId: session.sessionId, providerMessageId: st.id },
              { $set: { status: st.status } },
            );
            const ev =
              st.status === 'read'
                ? 'message.read'
                : st.status === 'delivered'
                  ? 'message.delivered'
                  : st.status === 'failed'
                    ? 'message.failed'
                    : 'message.sent';
            await this.webhooksService.dispatchEvent(session.sessionId, ev, {
              providerMessageId: st.id,
              status: st.status,
              recipientId: st.recipient_id,
            });
          }
        }
      }
    }
  }
}

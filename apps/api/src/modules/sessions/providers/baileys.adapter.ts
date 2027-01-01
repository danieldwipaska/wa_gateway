import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as QRCode from 'qrcode';
import pino from 'pino';
import { DEFAULT_ANTI_BAN_CONFIG, SessionStatus } from '@wa-gateway/shared';
import { toBaileysJid } from '../../../common/phone.util';
import {
  WhatsAppSendInput,
  WhatsAppSendResult,
} from './whatsapp-provider.interface';

const INBOUND_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
const INBOUND_DEDUPE_MAX_ENTRIES = 10_000;
const MAX_INBOUND_AGE_SECONDS = Math.max(
  30,
  parseInt(process.env.WA_INBOUND_MAX_AGE_SECONDS || '180', 10) || 180,
);
const MIN_OUTBOUND_DELAY_FLOOR_MS = Math.max(
  500,
  parseInt(process.env.WA_MIN_OUTBOUND_DELAY_MS || '1000', 10) || 1000,
);
const MAX_OUTBOUND_DELAY_CEILING_MS = 15_000;

export function extractMessageTimestampSeconds(ts: unknown): number {
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts > 1_000_000_000_000 ? Math.floor(ts / 1000) : Math.floor(ts);
  }
  if (typeof ts === 'string' && ts.trim()) {
    const parsed = Number(ts);
    if (Number.isFinite(parsed)) {
      return parsed > 1_000_000_000_000
        ? Math.floor(parsed / 1000)
        : Math.floor(parsed);
    }
  }
  if (ts && typeof ts === 'object') {
    const maybeLong = ts as { toNumber?: () => number; low?: number };
    if (typeof maybeLong.toNumber === 'function') {
      const val = maybeLong.toNumber();
      if (Number.isFinite(val)) return Math.floor(val);
    }
    if (typeof maybeLong.low === 'number' && Number.isFinite(maybeLong.low)) {
      return Math.floor(maybeLong.low);
    }
  }
  return 0;
}

export function isStaleInboundTimestamp(
  messageTimestamp: unknown,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxAgeSeconds = MAX_INBOUND_AGE_SECONDS,
): boolean {
  const msgSec = extractMessageTimestampSeconds(messageTimestamp);
  if (msgSec <= 0) return false;
  return nowSeconds - msgSec > maxAgeSeconds;
}

export function computeAntiBanDelayMs(
  antiBan?: Partial<typeof DEFAULT_ANTI_BAN_CONFIG>,
): number {
  const minRaw =
    antiBan?.minDelayMs !== undefined
      ? Number(antiBan.minDelayMs)
      : DEFAULT_ANTI_BAN_CONFIG.minDelayMs;
  const maxRaw =
    antiBan?.maxDelayMs !== undefined
      ? Number(antiBan.maxDelayMs)
      : DEFAULT_ANTI_BAN_CONFIG.maxDelayMs;

  const min = Math.min(
    MAX_OUTBOUND_DELAY_CEILING_MS,
    Math.max(
      MIN_OUTBOUND_DELAY_FLOOR_MS,
      Number.isFinite(minRaw) ? minRaw : DEFAULT_ANTI_BAN_CONFIG.minDelayMs,
    ),
  );
  const max = Math.min(
    MAX_OUTBOUND_DELAY_CEILING_MS,
    Math.max(
      min,
      Number.isFinite(maxRaw) ? maxRaw : DEFAULT_ANTI_BAN_CONFIG.maxDelayMs,
    ),
  );
  return min + Math.floor(Math.random() * (max - min + 1));
}

export interface BaileysCallbacks {
  onStatusChange: (
    sessionId: string,
    status: SessionStatus,
    extra?: {
      qrCodeDataUrl?: string;
      pairingCode?: string;
      phoneNumber?: string;
      lastError?: string;
      authExpired?: boolean;
      disconnectCode?: number;
    },
  ) => Promise<void> | void;
  onInboundMessage: (
    sessionId: string,
    data: {
      from: string;
      isGroup: boolean;
      participant?: string;
      messageId: string;
      type: string;
      text: string;
      pushName?: string;
      timestamp: string;
      messageTimestamp?: string;
    },
  ) => Promise<void> | void;
  onMessageStatus: (
    sessionId: string,
    data: { providerMessageId: string; status: 'delivered' | 'read' },
  ) => Promise<void> | void;
}

interface ActiveBaileysInstance {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sock: any;
  status: SessionStatus;
  qrCodeDataUrl: string;
  pairingCode: string;
  reconnectAttempts: number;
  reconnectTimer: NodeJS.Timeout | null;
  manualStop: boolean;
  credsSaveChain: Promise<void>;
}

const dynamicImportBaileys = new Function(
  'return import("@whiskeysockets/baileys")',
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
) as () => Promise<any>;

@Injectable()
export class BaileysAdapter {
  private readonly logger = new Logger(BaileysAdapter.name);
  private readonly instances = new Map<string, ActiveBaileysInstance>();
  private readonly seenInboundMessages = new Map<string, number>();
  private readonly sessionSendChains = new Map<string, Promise<unknown>>();
  private callbacks: BaileysCallbacks | null = null;

  registerCallbacks(callbacks: BaileysCallbacks) {
    this.callbacks = callbacks;
  }

  private markInboundSeen(sessionId: string, messageId: string): boolean {
    if (!messageId) return false;
    const now = Date.now();
    if (this.seenInboundMessages.size >= INBOUND_DEDUPE_MAX_ENTRIES) {
      for (const [k, ts] of this.seenInboundMessages.entries()) {
        if (now - ts > INBOUND_DEDUPE_TTL_MS) {
          this.seenInboundMessages.delete(k);
        }
      }
      if (this.seenInboundMessages.size >= INBOUND_DEDUPE_MAX_ENTRIES) {
        const oldestKey = this.seenInboundMessages.keys().next().value;
        if (oldestKey) this.seenInboundMessages.delete(oldestKey);
      }
    }

    const key = `${sessionId}:${messageId}`;
    const existingTs = this.seenInboundMessages.get(key);
    if (existingTs && now - existingTs <= INBOUND_DEDUPE_TTL_MS) {
      return true;
    }
    this.seenInboundMessages.set(key, now);
    return false;
  }

  private runWithSessionSendLock<T>(
    sessionId: string,
    task: () => Promise<T>,
  ): Promise<T> {
    const previous = this.sessionSendChains.get(sessionId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.sessionSendChains.set(sessionId, tail);
    void tail.finally(() => {
      if (this.sessionSendChains.get(sessionId) === tail) {
        this.sessionSendChains.delete(sessionId);
      }
    });
    return next;
  }

  private getAuthDir(sessionId: string): string {
    const baseDir = path.resolve(
      process.cwd(),
      process.env.BAILEYS_AUTH_DIR || './.baileys_auth',
    );
    const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(baseDir, safeId);
  }

  private restoreCredsBackupIfNeeded(authDir: string) {
    const credsPath = path.join(authDir, 'creds.json');
    const backupPath = path.join(authDir, 'creds.json.bak');
    try {
      if (fs.existsSync(credsPath)) {
        const raw = fs.readFileSync(credsPath, 'utf8').trim();
        if (raw) {
          JSON.parse(raw);
          return;
        }
      }
      if (fs.existsSync(backupPath)) {
        fs.copyFileSync(backupPath, credsPath);
        this.logger.warn(`Restored corrupted creds.json from backup in ${authDir}`);
      }
    } catch {
      if (fs.existsSync(backupPath)) {
        try {
          fs.copyFileSync(backupPath, credsPath);
        } catch {
          // Ignore fallback copy failure
        }
      }
    }
  }

  getRuntimeInfo(sessionId: string) {
    const inst = this.instances.get(sessionId);
    if (!inst) {
      return { status: 'stopped' as SessionStatus, qrCodeDataUrl: '', pairingCode: '' };
    }
    return {
      status: inst.status,
      qrCodeDataUrl: inst.qrCodeDataUrl,
      pairingCode: inst.pairingCode,
    };
  }

  isConnected(sessionId: string): boolean {
    const inst = this.instances.get(sessionId);
    return Boolean(inst && inst.status === 'connected' && inst.sock);
  }

  async startSession(sessionId: string): Promise<void> {
    const existing = this.instances.get(sessionId);
    if (existing?.reconnectTimer) {
      clearTimeout(existing.reconnectTimer);
      existing.reconnectTimer = null;
    }
    if (existing?.sock) {
      try {
        existing.sock.ev?.removeAllListeners?.();
        existing.sock.end?.(undefined);
      } catch {
        // Ignore cleanup errors
      }
    }

    const authDir = this.getAuthDir(sessionId);
    fs.mkdirSync(authDir, { recursive: true });
    this.restoreCredsBackupIfNeeded(authDir);

    const instance: ActiveBaileysInstance = {
      sock: null,
      status: 'initializing',
      qrCodeDataUrl: '',
      pairingCode: '',
      reconnectAttempts: existing?.reconnectAttempts ?? 0,
      reconnectTimer: null,
      manualStop: false,
      credsSaveChain: Promise.resolve(),
    };
    this.instances.set(sessionId, instance);
    await this.callbacks?.onStatusChange(sessionId, 'initializing', {
      qrCodeDataUrl: '',
      pairingCode: '',
      lastError: '',
    });

    try {
      const baileys = await dynamicImportBaileys();
      const { state, saveCreds } = await baileys.useMultiFileAuthState(authDir);
      let version: [number, number, number] | undefined;
      try {
        const latest = await baileys.fetchLatestBaileysVersion();
        version = latest.version;
      } catch {
        version = undefined;
      }

      const sock = baileys.makeWASocket({
        version,
        auth: {
          creds: state.creds,
          keys: baileys.makeCacheableSignalKeyStore(
            state.keys,
            pino({ level: 'silent' }),
          ),
        },
        logger: pino({ level: 'silent' }),
        browser: baileys.Browsers.ubuntu('WA-Gateway'),
        printQRInTerminal: false,
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });

      instance.sock = sock;

      sock.ev.on('creds.update', () => {
        instance.credsSaveChain = instance.credsSaveChain
          .then(async () => {
            await saveCreds();
            const credsPath = path.join(authDir, 'creds.json');
            if (fs.existsSync(credsPath)) {
              fs.copyFileSync(credsPath, path.join(authDir, 'creds.json.bak'));
            }
          })
          .catch((err) => {
            this.logger.error(`Failed saving creds for ${sessionId}: ${err.message}`);
          });
      });

      sock.ev.on(
        'connection.update',
        async (update: {
          connection?: string;
          qr?: string;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          lastDisconnect?: { error?: any };
        }) => {
          const { connection, qr, lastDisconnect } = update;

          if (qr) {
            try {
              const dataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
              instance.status = 'qr_ready';
              instance.qrCodeDataUrl = dataUrl;
              await this.callbacks?.onStatusChange(sessionId, 'qr_ready', {
                qrCodeDataUrl: dataUrl,
                lastError: '',
              });
            } catch (err) {
              this.logger.error(`QR generation failed: ${(err as Error).message}`);
            }
          }

          if (connection === 'open') {
            instance.status = 'connected';
            instance.qrCodeDataUrl = '';
            instance.pairingCode = '';
            instance.reconnectAttempts = 0;
            const rawId: string = sock.user?.id || '';
            const phoneNumber = rawId.split(':')[0]?.split('@')[0] || '';
            this.logger.log(`Session ${sessionId} connected (${phoneNumber})`);
            await this.callbacks?.onStatusChange(sessionId, 'connected', {
              qrCodeDataUrl: '',
              pairingCode: '',
              phoneNumber,
              lastError: '',
            });
          }

          if (connection === 'close') {
            const statusCode =
              lastDisconnect?.error?.output?.statusCode ??
              lastDisconnect?.error?.statusCode;
            const errMsg =
              lastDisconnect?.error?.message || `Disconnected (code ${statusCode ?? 'unknown'})`;
            const loggedOut =
              statusCode === baileys.DisconnectReason.loggedOut ||
              statusCode === baileys.DisconnectReason.forbidden;

            instance.qrCodeDataUrl = '';
            instance.status = 'disconnected';
            await this.callbacks?.onStatusChange(sessionId, 'disconnected', {
              qrCodeDataUrl: '',
              lastError: loggedOut
                ? `WhatsApp authentication expired or logged out (code ${statusCode})`
                : errMsg,
              authExpired: loggedOut,
              disconnectCode: typeof statusCode === 'number' ? statusCode : undefined,
            });

            if (!instance.manualStop && !loggedOut) {
              instance.reconnectAttempts += 1;
              const exp = Math.min(instance.reconnectAttempts - 1, 5);
              const delayMs =
                Math.min(2000 * Math.pow(2, exp), 60_000) +
                Math.floor(Math.random() * 1000);
              this.logger.warn(
                `Session ${sessionId} closed (${errMsg}). Reconnecting in ${delayMs}ms...`,
              );
              instance.reconnectTimer = setTimeout(() => {
                void this.startSession(sessionId);
              }, delayMs);
            }
          }
        },
      );

      sock.ev.on(
        'messages.upsert',
        async (event: {
          type: string;
          requestId?: string;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          messages: any[];
        }) => {
          if (event.type !== 'notify') return;
          if (event.requestId) {
            this.logger.debug(
              `Ignoring PDO/sync messages.upsert (requestId=${event.requestId}) on session ${sessionId}`,
            );
            return;
          }

          const myJid: string = sock.user?.id || '';
          const myLid: string = sock.user?.lid || '';

          for (const msg of event.messages || []) {
            if (!msg.message || msg.key?.fromMe) continue;
            if (msg.messageStubType || msg.broadcast) continue;

            const rawRemoteJid: string = msg.key?.remoteJid || '';
            const remoteJidAlt: string = msg.key?.remoteJidAlt || '';
            const remoteJid =
              rawRemoteJid.endsWith('@lid') &&
              remoteJidAlt.endsWith('@s.whatsapp.net')
                ? remoteJidAlt
                : rawRemoteJid;

            if (
              !remoteJid ||
              remoteJid === 'status@broadcast' ||
              remoteJid.endsWith('@broadcast') ||
              remoteJid.endsWith('@newsletter') ||
              baileys.isJidBroadcast?.(remoteJid) ||
              baileys.isJidStatusBroadcast?.(remoteJid) ||
              baileys.isJidNewsletter?.(remoteJid)
            ) {
              continue;
            }

            const isSelfJid =
              (myJid &&
                (baileys.areJidsSameUser?.(remoteJid, myJid) ||
                  baileys.areJidsSameUser?.(rawRemoteJid, myJid))) ||
              (myLid &&
                (baileys.areJidsSameUser?.(remoteJid, myLid) ||
                  baileys.areJidsSameUser?.(rawRemoteJid, myLid)));
            if (isSelfJid) {
              continue;
            }

            if (
              msg.message.editedMessage ||
              msg.message.protocolMessage ||
              msg.message.reactionMessage ||
              msg.message.pollUpdateMessage
            ) {
              continue;
            }

            const normalized = baileys.normalizeMessageContent(msg.message);
            if (
              !normalized ||
              normalized.protocolMessage ||
              normalized.reactionMessage ||
              normalized.pollUpdateMessage
            ) {
              continue;
            }

            if (
              typeof baileys.isRealMessage === 'function' &&
              !baileys.isRealMessage(msg)
            ) {
              continue;
            }

            const contentType = baileys.getContentType(normalized) || 'unknown';
            if (contentType === 'senderKeyDistributionMessage') {
              continue;
            }

            if (isStaleInboundTimestamp(msg.messageTimestamp)) {
              const msgSec = extractMessageTimestampSeconds(
                msg.messageTimestamp,
              );
              this.logger.debug(
                `Ignoring stale inbound message ${msg.key?.id || ''} on ${sessionId} (age=${Math.floor(Date.now() / 1000) - msgSec}s)`,
              );
              continue;
            }

            const providerMsgId: string = msg.key?.id || '';
            if (providerMsgId && this.markInboundSeen(sessionId, providerMsgId)) {
              this.logger.debug(
                `Ignoring duplicate inbound message ${providerMsgId} on ${sessionId}`,
              );
              continue;
            }

            let text =
              normalized?.conversation ||
              normalized?.extendedTextMessage?.text ||
              normalized?.imageMessage?.caption ||
              normalized?.documentMessage?.caption ||
              '';

            if (!text && contentType === 'buttonsResponseMessage') {
              text =
                normalized?.buttonsResponseMessage?.selectedButtonId ||
                normalized?.buttonsResponseMessage?.selectedDisplayText ||
                '';
            } else if (!text && contentType === 'listResponseMessage') {
              text =
                normalized?.listResponseMessage?.singleSelectReply
                  ?.selectedRowId ||
                normalized?.listResponseMessage?.title ||
                '';
            } else if (!text && contentType === 'templateButtonReplyMessage') {
              text =
                normalized?.templateButtonReplyMessage?.selectedId ||
                normalized?.templateButtonReplyMessage?.selectedDisplayText ||
                '';
            } else if (!text && contentType === 'interactiveResponseMessage') {
              const interactiveRes =
                typeof baileys.getInteractiveResponse === 'function'
                  ? baileys.getInteractiveResponse(normalized)
                  : null;
              text = interactiveRes?.id || interactiveRes?.text || '';
            }

            const isGroup = remoteJid.endsWith('@g.us');
            const participant: string | undefined = isGroup
              ? msg.key?.participantAlt || msg.key?.participant || undefined
              : undefined;

            const msgTimestampSec = extractMessageTimestampSeconds(
              msg.messageTimestamp,
            );

            await this.callbacks?.onInboundMessage(sessionId, {
              from: remoteJid,
              isGroup,
              ...(participant ? { participant } : {}),
              messageId: providerMsgId,
              type: contentType,
              text,
              pushName: msg.pushName || '',
              timestamp: new Date().toISOString(),
              ...(msgTimestampSec > 0
                ? {
                    messageTimestamp: new Date(
                      msgTimestampSec * 1000,
                    ).toISOString(),
                  }
                : {}),
            });
          }
        },
      );

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      sock.ev.on('messages.update', async (updates: any[]) => {
        for (const u of updates || []) {
          const status = u.update?.status;
          const id = u.key?.id;
          if (!id) continue;
          if (status === 3) {
            await this.callbacks?.onMessageStatus(sessionId, {
              providerMessageId: id,
              status: 'delivered',
            });
          } else if (status === 4) {
            await this.callbacks?.onMessageStatus(sessionId, {
              providerMessageId: id,
              status: 'read',
            });
          }
        }
      });
    } catch (err) {
      const msg = (err as Error).message || 'Failed to initialize Baileys session';
      instance.status = 'error';
      await this.callbacks?.onStatusChange(sessionId, 'error', { lastError: msg });
      throw err;
    }
  }

  async requestPairingCode(
    sessionId: string,
    phoneNumber: string,
  ): Promise<string> {
    let instance = this.instances.get(sessionId);
    if (!instance || !instance.sock) {
      await this.startSession(sessionId);
      await new Promise((r) => setTimeout(r, 1500));
      instance = this.instances.get(sessionId);
    }
    if (!instance?.sock) {
      throw new Error('Session socket is not initialized');
    }

    const digits = phoneNumber.replace(/\D/g, '');
    if (digits.length < 8) {
      throw new Error('Provide a valid international phone number (e.g. 628123456789)');
    }

    const code: string = await instance.sock.requestPairingCode(digits);
    instance.status = 'pairing_code';
    instance.pairingCode = code;
    await this.callbacks?.onStatusChange(sessionId, 'pairing_code', {
      pairingCode: code,
    });
    return code;
  }

  async stopSession(sessionId: string): Promise<void> {
    const instance = this.instances.get(sessionId);
    if (!instance) return;

    instance.manualStop = true;
    if (instance.reconnectTimer) {
      clearTimeout(instance.reconnectTimer);
      instance.reconnectTimer = null;
    }
    try {
      await instance.credsSaveChain;
      instance.sock?.ev?.removeAllListeners?.();
      instance.sock?.end?.(undefined);
    } catch {
      // Ignore socket close error
    }
    instance.sock = null;
    instance.status = 'stopped';
    instance.qrCodeDataUrl = '';
    instance.pairingCode = '';
    await this.callbacks?.onStatusChange(sessionId, 'stopped', {
      qrCodeDataUrl: '',
      pairingCode: '',
    });
  }

  async resetAuth(sessionId: string): Promise<void> {
    await this.stopSession(sessionId);
    const prefix = `${sessionId}:`;
    for (const key of this.seenInboundMessages.keys()) {
      if (key.startsWith(prefix)) {
        this.seenInboundMessages.delete(key);
      }
    }
    const authDir = this.getAuthDir(sessionId);
    if (fs.existsSync(authDir)) {
      fs.rmSync(authDir, { recursive: true, force: true });
    }
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.instances.keys());
    await Promise.all(ids.map((id) => this.stopSession(id)));
  }

  async sendMessage(
    sessionId: string,
    input: WhatsAppSendInput,
  ): Promise<WhatsAppSendResult> {
    return this.runWithSessionSendLock(sessionId, async () => {
      const instance = this.instances.get(sessionId);
      if (!instance || !instance.sock || instance.status !== 'connected') {
        throw new Error(`Baileys session "${sessionId}" is not connected`);
      }

      const jid = toBaileysJid(input.to);
      const sock = instance.sock;
      const antiBan = {
        ...DEFAULT_ANTI_BAN_CONFIG,
        ...(input.antiBan || {}),
      };

      // Always enforce anti-ban human-like delay + optional typing simulation
      const delayMs = computeAntiBanDelayMs(antiBan);
      if (antiBan.simulateTyping !== false) {
        await sock.sendPresenceUpdate('composing', jid).catch(() => undefined);
      }
      await new Promise((r) => setTimeout(r, delayMs));
      if (antiBan.simulateTyping !== false) {
        await sock.sendPresenceUpdate('paused', jid).catch(() => undefined);
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let sent: any;
      if (input.type === 'text' || input.type === 'template') {
        const text =
          input.text || `[Template: ${input.templateName || 'message'}]`;
        const textPayload = input.disableLinkPreview
          ? { text, linkPreview: null }
          : { text };

        if (
          input.type === 'text' &&
          Array.isArray(input.buttons) &&
          input.buttons.length > 0
        ) {
          const buttons = input.buttons;
          const nativeFlowButtons =
            buttons.length <= 10
              ? buttons.map((b) => ({
                  type: 'quick_reply',
                  text: String(b.text || b.id || 'Pilih').slice(0, 24),
                  id: String(b.id || b.text || ''),
                }))
              : [
                  {
                    type: 'single_select',
                    title: 'Pilih Menu / Dokumen',
                    sections: [
                      {
                        title: 'Menu & Daftar Dokumen',
                        rows: buttons.map((b) => ({
                          title: String(b.text || b.id || 'Pilih').slice(0, 24),
                          description: String(
                            b.description || `Ketik: ${b.id}`,
                          ).slice(0, 72),
                          id: String(b.id || b.text || ''),
                        })),
                      },
                    ],
                  },
                ];

          const interactivePayload = {
            interactive: {
              body: text,
              footer: input.footer || '',
              nativeFlow: { buttons: nativeFlowButtons },
            },
          };

          try {
            sent = await sock.sendMessage(jid, interactivePayload);
          } catch (interactiveErr) {
            this.logger.warn(
              `Interactive button send failed for ${jid} on session ${sessionId}, falling back to plain text: ${(interactiveErr as Error).message}`,
            );
            sent = await sock.sendMessage(jid, textPayload);
          }
        } else {
          sent = await sock.sendMessage(jid, textPayload);
        }
      } else if (input.type === 'image') {
        const media = input.mediaBase64
          ? Buffer.from(input.mediaBase64, 'base64')
          : { url: input.mediaUrl };
        sent = await sock.sendMessage(jid, {
          image: media,
          caption: input.caption || input.text || '',
        });
      } else if (input.type === 'document') {
        const media = input.mediaBase64
          ? Buffer.from(input.mediaBase64, 'base64')
          : { url: input.mediaUrl };
        sent = await sock.sendMessage(jid, {
          document: media,
          mimetype: input.mimetype || 'application/pdf',
          fileName: input.filename || 'document.pdf',
          caption: input.caption || '',
        });
      } else {
        throw new Error(`Unsupported message type: ${input.type}`);
      }

      return {
        providerMessageId: sent?.key?.id || `baileys_${Date.now()}`,
      };
    });
  }
}

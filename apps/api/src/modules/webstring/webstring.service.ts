import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Connection, Model } from 'mongoose';
import {
  createWebstringAgent,
  type AgentEventInput,
  type AppSnapshot,
  type WebstringAgent,
} from 'webstring-agent-sdk';
import { SessionStatus } from '@wa-gateway/shared';
import { OUTBOUND_QUEUE } from '../../common/queues.constants';
import { Session, SessionDocument } from '../../schemas/session.schema';

const AUTH_EXPIRED_PATTERN = /logged\s*out|expired|unlinked|401/i;

@Injectable()
export class WebstringService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebstringService.name);
  private readonly agent: WebstringAgent;
  private readonly authExpiredSessions = new Map<
    string,
    { reason: string; code?: number }
  >();
  private isShuttingDown = false;

  constructor(
    @InjectConnection()
    private readonly mongoConnection: Connection,
    @InjectQueue(OUTBOUND_QUEUE)
    private readonly outboundQueue: Queue,
    @InjectModel(Session.name)
    private readonly sessionModel: Model<SessionDocument>,
  ) {
    this.agent = createWebstringAgent({
      appName: 'wa-gateway',
      appVersion: '1.0.0',
      initialHealthStatus: 'starting',
      initialDelayMs: 2000,
      logger: {
        log: (msg) => this.logger.log(msg),
        warn: (msg) => this.logger.warn(msg),
      },
      getAppStatus: () => this.collectAppHealth(),
    });
  }

  onModuleInit() {
    this.isShuttingDown = false;
    this.agent.start();
  }

  async onModuleDestroy() {
    this.isShuttingDown = true;
    await this.agent.stop({ flush: true, timeoutMs: 1500 });
  }

  async reportEvent(event: AgentEventInput) {
    return this.agent.reportEvent(event);
  }

  async handleSessionStatusChange(input: {
    sessionId: string;
    status: SessionStatus;
    lastError?: string;
    authExpired?: boolean;
    disconnectCode?: number;
  }) {
    if (this.isShuttingDown || !this.agent.isEnabled()) return;

    const { sessionId, status, lastError = '', authExpired = false, disconnectCode } = input;

    if (status === 'connected' || status === 'qr_ready' || status === 'initializing') {
      this.authExpiredSessions.delete(sessionId);
    }

    if (authExpired) {
      const reason =
        lastError || `Session "${sessionId}" authentication expired or logged out`;
      this.authExpiredSessions.set(sessionId, { reason, code: disconnectCode });

      const otherConnected = await this.sessionModel
        .countDocuments({ sessionId: { $ne: sessionId }, status: 'connected' })
        .catch(() => 0);

      if (otherConnected > 0) {
        await this.reportEvent({
          type: 'WHATSAPP_AUTH_EXPIRED',
          severity: 'critical',
          title: `WhatsApp Authentication Expired: ${sessionId}`,
          description: `Session "${sessionId}" requires re-authentication (QR scan). Details: ${reason}`,
          details: {
            sessionId,
            disconnectCode: disconnectCode ?? 'unknown',
            lastError: reason,
          },
        });
      }
    }

    if (
      authExpired ||
      status === 'connected' ||
      status === 'disconnected' ||
      status === 'error' ||
      status === 'qr_ready' ||
      status === 'pairing_code' ||
      status === 'stopped'
    ) {
      await this.agent.sendHeartbeat();
    }
  }

  private async collectAppHealth(): Promise<Partial<AppSnapshot>> {
    if (this.isShuttingDown) {
      return {
        healthStatus: 'stopped',
        lastError: 'WA Gateway service shutting down',
        metrics: { shuttingDown: true },
      } as Partial<AppSnapshot>;
    }

    const mongoOk = this.mongoConnection.readyState === 1;
    let redisOk = false;
    try {
      const client = (await this.outboundQueue.getBackend().client) as unknown as {
        status?: string;
        ping?: () => Promise<string>;
      };
      redisOk =
        client.status === 'ready' ||
        (typeof client.ping === 'function' && (await client.ping()) === 'PONG');
    } catch {
      redisOk = false;
    }

    if (!mongoOk || !redisOk) {
      const issues: string[] = [];
      if (!mongoOk) issues.push('MongoDB disconnected');
      if (!redisOk) issues.push('Redis disconnected');
      return {
        healthStatus: 'error',
        lastError: issues.join(', '),
        metrics: { mongoConnected: mongoOk, redisConnected: redisOk },
      } as Partial<AppSnapshot>;
    }

    try {
      const sessions = await this.sessionModel
        .find()
        .select('sessionId status lastError')
        .lean();

      const connectedCount = sessions.filter(
        (s) => s.status === 'connected',
      ).length;
      const disconnectedList = sessions.filter(
        (s) => s.status === 'disconnected',
      );
      const erroredList = sessions.filter((s) => s.status === 'error');
      const stoppedList = sessions.filter((s) => s.status === 'stopped');

      const metrics = {
        totalSessions: sessions.length,
        connectedSessions: connectedCount,
        disconnectedSessions: disconnectedList.length,
        erroredSessions: erroredList.length,
        stoppedSessions: stoppedList.length,
      };

      if (sessions.length === 0) {
        return { healthStatus: 'online', lastError: '', metrics } as Partial<AppSnapshot>;
      }

      const errored = erroredList[0];
      if (connectedCount > 0) {
        return {
          healthStatus: 'connected',
          lastError: errored?.lastError || '',
          metrics,
        } as Partial<AppSnapshot>;
      }

      const expiredSession = sessions.find(
        (s) =>
          this.authExpiredSessions.has(s.sessionId) ||
          (s.status === 'disconnected' && AUTH_EXPIRED_PATTERN.test(s.lastError || '')),
      );
      if (expiredSession) {
        const tracked = this.authExpiredSessions.get(expiredSession.sessionId);
        return {
          healthStatus: 'expired',
          lastError:
            expiredSession.lastError ||
            tracked?.reason ||
            `Session "${expiredSession.sessionId}" authentication expired`,
          metrics,
        } as Partial<AppSnapshot>;
      }

      if (errored) {
        return {
          healthStatus: 'error',
          lastError:
            errored.lastError || `Session "${errored.sessionId}" in error state`,
          metrics,
        } as Partial<AppSnapshot>;
      }

      const disconnected = disconnectedList[0];
      if (disconnected) {
        return {
          healthStatus: 'disconnected',
          lastError:
            disconnected.lastError ||
            `Session "${disconnected.sessionId}" disconnected`,
          metrics,
        } as Partial<AppSnapshot>;
      }

      const qrReady = sessions.find(
        (s) => s.status === 'qr_ready' || s.status === 'pairing_code',
      );
      if (qrReady) {
        return {
          healthStatus: 'qr_ready',
          lastError: `Session "${qrReady.sessionId}" awaiting QR/pairing scan`,
          metrics,
        } as Partial<AppSnapshot>;
      }

      const initializing = sessions.find((s) => s.status === 'initializing');
      if (initializing) {
        return {
          healthStatus: 'starting',
          lastError: '',
          metrics,
        } as Partial<AppSnapshot>;
      }

      return {
        healthStatus: 'stopped',
        lastError: `All ${sessions.length} WhatsApp session(s) stopped`,
        metrics,
      } as Partial<AppSnapshot>;
    } catch (err) {
      return {
        healthStatus: 'error',
        lastError: (err as Error).message || 'Failed to query sessions',
      };
    }
  }
}

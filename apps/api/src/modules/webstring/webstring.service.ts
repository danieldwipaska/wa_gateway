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
  type AppHealthStatus,
  type WebstringAgent,
} from 'webstring-agent-sdk';
import { OUTBOUND_QUEUE } from '../../common/queues.constants';
import { Session, SessionDocument } from '../../schemas/session.schema';

@Injectable()
export class WebstringService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebstringService.name);
  private readonly agent: WebstringAgent;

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
      initialHealthStatus: 'online',
      initialDelayMs: 2000,
      logger: {
        log: (msg) => this.logger.log(msg),
        warn: (msg) => this.logger.warn(msg),
      },
      getAppStatus: () => this.collectAppHealth(),
    });
  }

  onModuleInit() {
    this.agent.start();
  }

  async onModuleDestroy() {
    await this.agent.stop({ flush: true, timeoutMs: 1500 });
  }

  async reportEvent(event: AgentEventInput) {
    return this.agent.reportEvent(event);
  }

  private async collectAppHealth(): Promise<{
    healthStatus: AppHealthStatus;
    lastError: string;
  }> {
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
      };
    }

    try {
      const sessions = await this.sessionModel
        .find()
        .select('sessionId status lastError')
        .lean();

      if (sessions.length === 0) {
        return { healthStatus: 'online', lastError: '' };
      }

      const connectedCount = sessions.filter(
        (s) => s.status === 'connected',
      ).length;
      const errored = sessions.find((s) => s.status === 'error');
      const disconnected = sessions.find((s) => s.status === 'disconnected');

      if (connectedCount > 0) {
        return {
          healthStatus: 'connected',
          lastError: errored?.lastError || '',
        };
      }

      if (errored) {
        return {
          healthStatus: 'error',
          lastError:
            errored.lastError || `Session "${errored.sessionId}" in error state`,
        };
      }

      if (disconnected) {
        return {
          healthStatus: 'disconnected',
          lastError: `Session "${disconnected.sessionId}" disconnected`,
        };
      }

      return { healthStatus: 'online', lastError: '' };
    } catch (err) {
      return {
        healthStatus: 'error',
        lastError: (err as Error).message || 'Failed to query sessions',
      };
    }
  }
}

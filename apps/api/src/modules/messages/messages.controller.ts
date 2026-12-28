import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiProperty,
  ApiPropertyOptional,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Connection, Model } from 'mongoose';
import { MessageLane, MessageType, OverviewStats } from '@wa-gateway/shared';
import {
  ApiKeyGuard,
  ApiKeyRequest,
  RequireScope,
} from '../auth/api-key.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MessagesService } from './messages.service';
import { SessionsService } from '../sessions/sessions.service';
import { Message, MessageDocument } from '../../schemas/message.schema';
import { OUTBOUND_QUEUE, WEBHOOK_QUEUE } from '../../common/queues.constants';

class SendMessageDto {
  @ApiProperty({ example: 'wa-primary' })
  @IsString()
  sessionId: string;

  @ApiProperty({ example: '6281234567890' })
  @IsString()
  to: string;

  @ApiProperty({
    enum: ['text', 'image', 'document', 'template'],
    example: 'text',
  })
  @IsIn(['text', 'image', 'document', 'template'])
  type: MessageType;

  @ApiPropertyOptional({
    enum: ['otp', 'transactional', 'broadcast'],
    example: 'transactional',
  })
  @IsOptional()
  @IsIn(['otp', 'transactional', 'broadcast'])
  lane?: MessageLane;

  @ApiPropertyOptional({ example: 'Hello from WA Gateway!' })
  @IsOptional()
  @IsString()
  text?: string;

  @ApiPropertyOptional({ example: 'https://example.com/image.png' })
  @IsOptional()
  @IsString()
  mediaUrl?: string;

  @ApiPropertyOptional({ description: 'Base64-encoded media payload' })
  @IsOptional()
  @IsString()
  mediaBase64?: string;

  @ApiPropertyOptional({ example: 'image/png' })
  @IsOptional()
  @IsString()
  mimetype?: string;

  @ApiPropertyOptional({ example: 'invoice.pdf' })
  @IsOptional()
  @IsString()
  filename?: string;

  @ApiPropertyOptional({ example: 'Your order receipt' })
  @IsOptional()
  @IsString()
  caption?: string;

  @ApiPropertyOptional({ example: 'otp_verification' })
  @IsOptional()
  @IsString()
  templateName?: string;

  @ApiPropertyOptional({ example: 'en_US' })
  @IsOptional()
  @IsString()
  templateLanguage?: string;

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
  })
  @IsOptional()
  @IsArray()
  templateComponents?: Record<string, unknown>[];

  @ApiPropertyOptional({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description: 'Interactive quick-reply / list buttons (Baileys sessions)',
  })
  @IsOptional()
  @IsArray()
  buttons?: { id: string; text: string; description?: string }[];

  @ApiPropertyOptional({ example: 'GPIB Immanuel Malang' })
  @IsOptional()
  @IsString()
  footer?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  disableLinkPreview?: boolean;

  @ApiPropertyOptional({ example: 0, minimum: 0, maximum: 86_400_000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86_400_000)
  delayMs?: number;
}

@ApiTags('Public Developer API (v1)')
@ApiSecurity('X-API-Key')
@UseGuards(ApiKeyGuard)
@Controller('v1')
export class PublicMessagesController {
  constructor(
    private readonly messagesService: MessagesService,
    private readonly sessionsService: SessionsService,
  ) {}

  @Post('messages')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequireScope('messages:send')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Unique key to prevent duplicate message delivery on retries',
  })
  send(
    @Body() dto: SendMessageDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: ApiKeyRequest,
  ) {
    return this.messagesService.enqueueMessage(
      { ...dto, idempotencyKey },
      req.apiKey,
    );
  }

  @Get('messages/:messageId')
  @RequireScope('messages:read')
  getStatus(@Param('messageId') messageId: string) {
    return this.messagesService.getByMessageId(messageId);
  }

  @Get('sessions')
  @RequireScope('sessions:read')
  async listAllowedSessions(@Req() req: ApiKeyRequest) {
    const all = await this.sessionsService.list();
    const allowed = req.apiKey?.allowedSessionIds || [];
    const filtered =
      allowed.length > 0
        ? all.filter((s) => allowed.includes(s.sessionId))
        : all;
    return filtered.map((s) => ({
      sessionId: s.sessionId,
      name: s.name,
      engine: s.engine,
      status: s.status,
      phoneNumber: s.phoneNumber,
    }));
  }
}

@ApiTags('Admin Messages & Overview')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin')
export class AdminMessagesController {
  constructor(
    private readonly messagesService: MessagesService,
    private readonly sessionsService: SessionsService,
    @InjectModel(Message.name)
    private readonly messageModel: Model<MessageDocument>,
    @InjectQueue(OUTBOUND_QUEUE)
    private readonly outboundQueue: Queue,
    @InjectQueue(WEBHOOK_QUEUE)
    private readonly webhookQueue: Queue,
    @InjectConnection()
    private readonly mongoConnection: Connection,
  ) {}

  @Get('messages')
  listMessages(
    @Query('sessionId') sessionId?: string,
    @Query('status') status?: string,
    @Query('lane') lane?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.messagesService.list({
      sessionId,
      status,
      lane,
      search,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Post('messages/test-send')
  @HttpCode(HttpStatus.ACCEPTED)
  adminTestSend(@Body() dto: SendMessageDto) {
    return this.messagesService.enqueueMessage(dto);
  }

  @Post('messages/:messageId/retry')
  retry(@Param('messageId') messageId: string) {
    return this.messagesService.retryMessage(messageId);
  }

  @Get('overview')
  async overview(): Promise<OverviewStats> {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [sessions, totalToday, sent, failed, queued, expired, outboundCounts, webhookCounts] =
      await Promise.all([
        this.sessionsService.list(),
        this.messageModel.countDocuments({ createdAt: { $gte: startOfToday } }),
        this.messageModel.countDocuments({
          createdAt: { $gte: startOfToday },
          status: { $in: ['sent', 'delivered', 'read'] },
        }),
        this.messageModel.countDocuments({
          createdAt: { $gte: startOfToday },
          status: 'failed',
        }),
        this.messageModel.countDocuments({
          status: { $in: ['queued', 'processing'] },
        }),
        this.messageModel.countDocuments({
          createdAt: { $gte: startOfToday },
          status: 'expired',
        }),
        this.outboundQueue.getJobCounts(
          'waiting',
          'active',
          'delayed',
          'completed',
          'failed',
        ),
        this.webhookQueue.getJobCounts(
          'waiting',
          'active',
          'delayed',
          'completed',
          'failed',
        ),
      ]);

    let redisStatus: 'connected' | 'disconnected' = 'disconnected';
    try {
      const client = (await this.outboundQueue.getBackend().client) as unknown as {
        status?: string;
        ping?: () => Promise<string>;
      };
      if (
        client.status === 'ready' ||
        (typeof client.ping === 'function' && (await client.ping()) === 'PONG')
      ) {
        redisStatus = 'connected';
      }
    } catch {
      redisStatus = 'disconnected';
    }

    return {
      sessions: {
        total: sessions.length,
        connected: sessions.filter((s) => s.status === 'connected').length,
        qrReady: sessions.filter(
          (s) => s.status === 'qr_ready' || s.status === 'pairing_code',
        ).length,
        disconnected: sessions.filter(
          (s) =>
            s.status === 'disconnected' ||
            s.status === 'stopped' ||
            s.status === 'error',
        ).length,
      },
      messages: { totalToday, sent, failed, queued, expired },
      queues: {
        outbound: {
          waiting: outboundCounts.waiting || 0,
          active: outboundCounts.active || 0,
          delayed: outboundCounts.delayed || 0,
          completed: outboundCounts.completed || 0,
          failed: outboundCounts.failed || 0,
        },
        webhooks: {
          waiting: webhookCounts.waiting || 0,
          active: webhookCounts.active || 0,
          delayed: webhookCounts.delayed || 0,
          completed: webhookCounts.completed || 0,
          failed: webhookCounts.failed || 0,
        },
      },
      infra: {
        mongodb:
          this.mongoConnection.readyState === 1 ? 'connected' : 'disconnected',
        redis: redisStatus,
        uptimeSeconds: Math.floor(process.uptime()),
      },
    };
  }
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  check() {
    return {
      status: 'ok',
      service: 'wa-gateway-api',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}

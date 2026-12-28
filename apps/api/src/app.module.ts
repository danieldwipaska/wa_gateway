import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { BullModule } from '@nestjs/bullmq';
import { JwtModule } from '@nestjs/jwt';
import * as path from 'path';

import { OUTBOUND_QUEUE, WEBHOOK_QUEUE } from './common/queues.constants';
import { AdminUser, AdminUserSchema } from './schemas/admin-user.schema';
import {
  AuthSettings,
  AuthSettingsSchema,
} from './schemas/auth-settings.schema';
import { Session, SessionSchema } from './schemas/session.schema';
import { ApiKey, ApiKeySchema } from './schemas/api-key.schema';
import { Webhook, WebhookSchema } from './schemas/webhook.schema';
import {
  WebhookDelivery,
  WebhookDeliverySchema,
} from './schemas/webhook-delivery.schema';
import { Message, MessageSchema } from './schemas/message.schema';

import { EventsGateway } from './modules/events/events.gateway';
import { AuthService } from './modules/auth/auth.service';
import { AuthController } from './modules/auth/auth.controller';
import { JwtAuthGuard } from './modules/auth/jwt-auth.guard';
import { RolesGuard } from './modules/auth/roles.guard';
import { AuthRateLimitGuard } from './modules/auth/auth-rate-limit.guard';
import { ApiKeyGuard } from './modules/auth/api-key.guard';
import { ApiKeysService } from './modules/api-keys/api-keys.service';
import { ApiKeysController } from './modules/api-keys/api-keys.controller';
import { WebhooksService } from './modules/webhooks/webhooks.service';
import { WebhooksProcessor } from './modules/webhooks/webhooks.processor';
import { WebhooksController } from './modules/webhooks/webhooks.controller';
import { BaileysAdapter } from './modules/sessions/providers/baileys.adapter';
import { MetaCloudAdapter } from './modules/sessions/providers/meta-cloud.adapter';
import { SessionsService } from './modules/sessions/sessions.service';
import {
  MetaWebhookController,
  SessionsController,
} from './modules/sessions/sessions.controller';
import { MessagesService } from './modules/messages/messages.service';
import { MessagesProcessor } from './modules/messages/messages.processor';
import { WebstringService } from './modules/webstring/webstring.service';
import {
  AdminMessagesController,
  HealthController,
  PublicMessagesController,
} from './modules/messages/messages.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(process.cwd(), '.env'),
        path.resolve(process.cwd(), '../../.env'),
      ],
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri:
          config.get<string>('MONGODB_URI') ||
          'mongodb://127.0.0.1:27017/wa_gateway',
      }),
    }),
    MongooseModule.forFeature([
      { name: AdminUser.name, schema: AdminUserSchema },
      { name: AuthSettings.name, schema: AuthSettingsSchema },
      { name: Session.name, schema: SessionSchema },
      { name: ApiKey.name, schema: ApiKeySchema },
      { name: Webhook.name, schema: WebhookSchema },
      { name: WebhookDelivery.name, schema: WebhookDeliverySchema },
      { name: Message.name, schema: MessageSchema },
    ]),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get<string>('REDIS_HOST') || '127.0.0.1',
          port: Number(config.get<string>('REDIS_PORT') || 6379),
          password: config.get<string>('REDIS_PASSWORD') || undefined,
          maxRetriesPerRequest: null,
        },
      }),
    }),
    BullModule.registerQueue(
      { name: OUTBOUND_QUEUE },
      { name: WEBHOOK_QUEUE },
    ),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const isProd = config.get<string>('NODE_ENV') === 'production';
        const configured = config.get<string>('JWT_SECRET')?.trim() || '';
        const isDefaultDevSecret = configured.startsWith('dev_jwt_secret_');

        if (isProd && (configured.length < 32 || isDefaultDevSecret)) {
          throw new Error(
            'JWT_SECRET must be set to a strong secret (minimum 32 chars) in production.',
          );
        }

        return {
          secret:
            configured ||
            'dev_jwt_secret_change_me_in_production_minimum_32_chars',
          signOptions: { expiresIn: '24h' },
        };
      },
    }),
  ],
  controllers: [
    HealthController,
    AuthController,
    ApiKeysController,
    WebhooksController,
    SessionsController,
    MetaWebhookController,
    PublicMessagesController,
    AdminMessagesController,
  ],
  providers: [
    EventsGateway,
    AuthService,
    JwtAuthGuard,
    RolesGuard,
    AuthRateLimitGuard,
    ApiKeyGuard,
    ApiKeysService,
    WebhooksService,
    WebhooksProcessor,
    BaileysAdapter,
    MetaCloudAdapter,
    SessionsService,
    MessagesService,
    MessagesProcessor,
    WebstringService,
  ],
})
export class AppModule {}

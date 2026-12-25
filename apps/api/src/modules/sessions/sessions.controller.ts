import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional, IsString } from 'class-validator';
import { AntiBanConfig, SessionEngine } from '@wa-gateway/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SessionsService } from './sessions.service';

class CreateSessionDto {
  @IsString()
  sessionId: string;

  @IsString()
  name: string;

  @IsIn(['baileys', 'meta_cloud'])
  engine: SessionEngine;

  @IsOptional()
  @IsString()
  metaPhoneNumberId?: string;

  @IsOptional()
  @IsString()
  metaWabaId?: string;

  @IsOptional()
  @IsString()
  metaAccessToken?: string;

  @IsOptional()
  @IsObject()
  antiBan?: Partial<AntiBanConfig>;
}

class UpdateSessionDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  metaPhoneNumberId?: string;

  @IsOptional()
  @IsString()
  metaWabaId?: string;

  @IsOptional()
  @IsString()
  metaAccessToken?: string;

  @IsOptional()
  @IsObject()
  antiBan?: Partial<AntiBanConfig>;
}

class PairingCodeDto {
  @IsString()
  phoneNumber: string;
}

@ApiTags('Admin Sessions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/sessions')
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get()
  list() {
    return this.sessionsService.list();
  }

  @Get(':sessionId')
  getOne(@Param('sessionId') sessionId: string) {
    return this.sessionsService.getBySessionId(sessionId);
  }

  @Post()
  create(@Body() dto: CreateSessionDto) {
    return this.sessionsService.create(dto);
  }

  @Patch(':sessionId')
  update(@Param('sessionId') sessionId: string, @Body() dto: UpdateSessionDto) {
    return this.sessionsService.update(sessionId, dto);
  }

  @Delete(':sessionId')
  remove(@Param('sessionId') sessionId: string) {
    return this.sessionsService.remove(sessionId);
  }

  @Post(':sessionId/start')
  start(@Param('sessionId') sessionId: string) {
    return this.sessionsService.start(sessionId);
  }

  @Post(':sessionId/stop')
  stop(@Param('sessionId') sessionId: string) {
    return this.sessionsService.stop(sessionId);
  }

  @Post(':sessionId/reset-auth')
  resetAuth(@Param('sessionId') sessionId: string) {
    return this.sessionsService.resetAuth(sessionId);
  }

  @Post(':sessionId/pairing-code')
  requestPairingCode(
    @Param('sessionId') sessionId: string,
    @Body() dto: PairingCodeDto,
  ) {
    return this.sessionsService.requestPairingCode(sessionId, dto.phoneNumber);
  }

  @Post(':sessionId/test-meta')
  testMeta(@Param('sessionId') sessionId: string) {
    return this.sessionsService.testMetaConnection(sessionId);
  }
}

@ApiTags('Meta Official Webhook')
@Controller('webhooks/meta')
export class MetaWebhookController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Get()
  verifyMetaWebhook(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    const expected =
      process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() ||
      'wa_gateway_meta_verify_token';
    if (mode === 'subscribe' && token === expected) {
      return challenge;
    }
    throw new ForbiddenException('Invalid Meta webhook verify token');
  }

  @Post()
  async receiveMetaWebhook(@Body() body: Record<string, unknown>) {
    await this.sessionsService.handleMetaWebhook(body);
    return { received: true };
  }
}

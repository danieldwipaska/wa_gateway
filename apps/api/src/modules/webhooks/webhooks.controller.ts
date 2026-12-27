import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
} from 'class-validator';
import { ALL_WEBHOOK_EVENTS, WebhookEventType } from '@wa-gateway/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WebhooksService } from './webhooks.service';

class CreateWebhookDto {
  @ApiProperty({ example: 'Order Notifications' })
  @IsString()
  name: string;

  @ApiProperty({
    example: '*',
    description: 'Target session ID or "*" for all sessions',
  })
  @IsString()
  sessionId: string;

  @ApiProperty({ example: 'https://example.com/webhooks/whatsapp' })
  @IsUrl({ require_tld: false })
  url: string;

  @ApiPropertyOptional({
    enum: ALL_WEBHOOK_EVENTS,
    isArray: true,
    example: ['message.inbound', 'message.failed'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  events?: WebhookEventType[];
}

class ToggleWebhookDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  isActive: boolean;
}

@ApiTags('Admin Webhooks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Get()
  list() {
    return this.webhooksService.list();
  }

  @Post()
  create(@Body() dto: CreateWebhookDto) {
    return this.webhooksService.create(dto);
  }

  @Patch(':id')
  toggle(@Param('id') id: string, @Body() dto: ToggleWebhookDto) {
    return this.webhooksService.toggleActive(id, dto.isActive);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.webhooksService.remove(id);
  }

  @Post(':id/test')
  sendTest(@Param('id') id: string) {
    return this.webhooksService.sendTest(id);
  }

  @Get('deliveries')
  listDeliveries(@Query('limit') limit?: string) {
    return this.webhooksService.listDeliveries(limit ? Number(limit) : 50);
  }

  @Post('deliveries/:id/replay')
  replay(@Param('id') id: string) {
    return this.webhooksService.replayDelivery(id);
  }
}

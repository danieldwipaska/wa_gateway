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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
} from 'class-validator';
import { WebhookEventType } from '@wa-gateway/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WebhooksService } from './webhooks.service';

class CreateWebhookDto {
  @IsString()
  name: string;

  @IsString()
  sessionId: string;

  @IsUrl({ require_tld: false })
  url: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  events?: WebhookEventType[];
}

class ToggleWebhookDto {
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

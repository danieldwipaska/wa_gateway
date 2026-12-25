import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { ApiKeyScope } from '@wa-gateway/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ApiKeysService } from './api-keys.service';

class CreateApiKeyDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedSessionIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  scopes?: ApiKeyScope[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  rateLimitPerMinute?: number;
}

class ToggleApiKeyDto {
  @IsBoolean()
  isActive: boolean;
}

@ApiTags('Admin API Keys')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin/api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Get()
  list() {
    return this.apiKeysService.list();
  }

  @Post()
  create(@Body() dto: CreateApiKeyDto) {
    return this.apiKeysService.create(dto);
  }

  @Patch(':id')
  toggle(@Param('id') id: string, @Body() dto: ToggleApiKeyDto) {
    return this.apiKeysService.toggleActive(id, dto.isActive);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.apiKeysService.remove(id);
  }
}

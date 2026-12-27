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
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { ALL_API_KEY_SCOPES, ApiKeyScope } from '@wa-gateway/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ApiKeysService } from './api-keys.service';

class CreateApiKeyDto {
  @ApiProperty({ example: 'Backend Order Service' })
  @IsString()
  name: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['wa-primary'],
    description: 'Restrict key to specific session IDs (empty = all sessions)',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedSessionIds?: string[];

  @ApiPropertyOptional({
    enum: ALL_API_KEY_SCOPES,
    isArray: true,
    example: ['messages:send', 'messages:read'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  scopes?: ApiKeyScope[];

  @ApiPropertyOptional({ example: 60, minimum: 1, maximum: 1000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  rateLimitPerMinute?: number;
}

class ToggleApiKeyDto {
  @ApiProperty({ example: true })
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

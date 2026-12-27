import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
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
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
} from 'class-validator';
import type { Response } from 'express';
import type { AdminRole, OAuthProvider } from '@wa-gateway/shared';
import { AuthService } from './auth.service';
import { AuthenticatedAdminRequest, JwtAuthGuard } from './jwt-auth.guard';
import { Roles } from './roles.decorator';
import { RolesGuard } from './roles.guard';
import { AuthRateLimitGuard } from './auth-rate-limit.guard';

class OAuthExchangeDto {
  @ApiProperty({ description: 'One-time OAuth exchange code from callback redirect' })
  @IsString()
  code: string;
}

class InviteAdminDto {
  @ApiProperty({ example: 'colleague@company.com' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({ example: 'Alex Developer' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    enum: ['super_admin', 'operator'],
    example: 'operator',
  })
  @IsOptional()
  @IsIn(['super_admin', 'operator'])
  role?: AdminRole;

  @ApiPropertyOptional({ example: 'alexdev' })
  @IsOptional()
  @IsString()
  githubUsername?: string;
}

class UpdateAdminUserDto {
  @ApiPropertyOptional({ example: 'Alex Developer' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ enum: ['super_admin', 'operator'] })
  @IsOptional()
  @IsIn(['super_admin', 'operator'])
  role?: AdminRole;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class UpdateAuthSettingsDto {
  @ApiPropertyOptional({
    type: [String],
    example: ['mycompany.com'],
    description: 'Verified email domains allowed to auto-provision via OAuth',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  allowedEmailDomains?: string[];

  @ApiPropertyOptional({
    enum: ['super_admin', 'operator'],
    example: 'operator',
    description: 'Default role assigned to newly auto-provisioned domain users',
  })
  @IsOptional()
  @IsIn(['super_admin', 'operator'])
  defaultDomainRole?: AdminRole;
}

@ApiTags('Admin Auth & Team')
@Controller('admin/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('providers')
  getProviders() {
    return { providers: this.authService.getEnabledProviders() };
  }

  @Get('oauth/:provider')
  @UseGuards(AuthRateLimitGuard)
  startOAuth(
    @Param('provider') provider: string,
    @Res() res: Response,
  ) {
    if (provider !== 'github' && provider !== 'google') {
      throw new BadRequestException('Unsupported OAuth provider');
    }
    const url = this.authService.buildAuthorizationUrl(provider as OAuthProvider);
    return res.redirect(url);
  }

  @Get('oauth/:provider/callback')
  @UseGuards(AuthRateLimitGuard)
  async oauthCallback(
    @Param('provider') provider: string,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    const webUrl = this.authService.getWebPublicUrl();
    if (provider !== 'github' && provider !== 'google') {
      return res.redirect(
        `${webUrl}/?oauth_error=${encodeURIComponent('Unsupported OAuth provider')}`,
      );
    }

    if (oauthError) {
      return res.redirect(
        `${webUrl}/?oauth_error=${encodeURIComponent(`OAuth cancelled: ${oauthError}`)}`,
      );
    }

    try {
      const exchangeCode = await this.authService.handleOAuthCallback(
        provider as OAuthProvider,
        code,
        state,
      );
      return res.redirect(
        `${webUrl}/?oauth_code=${encodeURIComponent(exchangeCode)}`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'OAuth authentication failed';
      return res.redirect(
        `${webUrl}/?oauth_error=${encodeURIComponent(message)}`,
      );
    }
  }

  @Post('oauth/exchange')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthRateLimitGuard)
  exchangeCode(@Body() dto: OAuthExchangeDto) {
    return this.authService.exchangeOAuthCode(dto.code);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async me(@Req() req: AuthenticatedAdminRequest) {
    const user = await this.authService.getProfile(req.adminUser!.sub);
    return { user };
  }

  @Get('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  @ApiBearerAuth()
  listUsers() {
    return this.authService.listUsers();
  }

  @Post('users')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  @ApiBearerAuth()
  inviteUser(@Body() dto: InviteAdminDto) {
    return this.authService.inviteUser(dto);
  }

  @Patch('users/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  @ApiBearerAuth()
  updateUser(
    @Param('id') id: string,
    @Body() dto: UpdateAdminUserDto,
    @Req() req: AuthenticatedAdminRequest,
  ) {
    return this.authService.updateUser(id, req.adminUser!.sub, dto);
  }

  @Delete('users/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  @ApiBearerAuth()
  removeUser(
    @Param('id') id: string,
    @Req() req: AuthenticatedAdminRequest,
  ) {
    return this.authService.removeUser(id, req.adminUser!.sub);
  }

  @Get('settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  @ApiBearerAuth()
  getSettings() {
    return this.authService.getAuthSettings();
  }

  @Patch('settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  @ApiBearerAuth()
  updateSettings(@Body() dto: UpdateAuthSettingsDto) {
    return this.authService.updateAuthSettings(dto);
  }
}

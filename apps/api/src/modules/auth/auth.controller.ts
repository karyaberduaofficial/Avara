import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { loginSchema } from '@avara/shared-types';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthenticatedUser, CurrentUser, Public } from '../../common/decorators/auth.decorators';
import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../../common/guards/jwt-auth.guard';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { getEnv } from '../../config/env';
import { AuthService } from './auth.service';

const refreshSchema = z.object({
  refreshToken: z.string().min(16).optional(),
});

const forgotSchema = z.object({
  email: z.string().trim().email(),
});

const resetSchema = z.object({
  token: z.string().min(16),
  newPassword: z.string().min(10, 'Password baru minimal 10 karakter').max(128),
});

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const parsed = parseOrThrow(loginSchema, body);
    const result = await this.authService.login(parsed.email, parsed.password, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.avaraRequestId,
    });

    this.setAuthCookies(reply, result.accessToken, result.refreshToken);
    return result;
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string; cookies?: Record<string, string> },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const parsed = parseOrThrow(refreshSchema, body ?? {});
    const token = parsed.refreshToken ?? req.cookies?.[REFRESH_COOKIE_NAME] ?? '';
    const result = await this.authService.refresh(token, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.avaraRequestId,
    });

    this.setAuthCookies(reply, result.accessToken, result.refreshToken);
    return result;
  }

  @ApiBearerAuth()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.authService.logout(user, {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: req.avaraRequestId,
    });

    reply.clearCookie(ACCESS_COOKIE_NAME, { path: '/' });
    reply.clearCookie(REFRESH_COOKIE_NAME, { path: '/' });
    return result;
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(forgotSchema, body);
    return this.authService.forgotPassword(parsed.email, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(resetSchema, body);
    return this.authService.resetPassword(parsed.token, parsed.newPassword, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMe(user);
  }

  private setAuthCookies(reply: FastifyReply, accessToken: string, refreshToken: string) {
    const env = getEnv();
    const isProd = env.NODE_ENV === 'production';
    reply.setCookie(ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: env.JWT_ACCESS_TTL_SECONDS,
    });
    reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: env.JWT_REFRESH_TTL_DAYS * 86_400,
    });
  }
}

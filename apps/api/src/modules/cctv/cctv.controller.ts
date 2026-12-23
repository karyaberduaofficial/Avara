import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  createCameraSchema,
  createFootageRequestSchema,
  reviewFootageRequestSchema,
} from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { CctvService } from './cctv.service';

@ApiTags('CCTV Privacy Engine')
@ApiBearerAuth()
@Controller('cctv')
export class CctvController {
  constructor(private readonly cctv: CctvService) {}

  @Get('cameras')
  listCameras(@CurrentUser() user: AuthenticatedUser) {
    return this.cctv.listCameras(user);
  }

  @Get('cameras/requestable-common')
  listRequestableCommon() {
    return this.cctv.listRequestableCommonCameras();
  }

  @RequirePermissions('cctv:config:manage')
  @Post('cameras')
  registerCamera(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createCameraSchema, body);
    return this.cctv.registerCamera(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Post('cameras/:id/session')
  @HttpCode(HttpStatus.OK)
  createStreamSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.cctv.createStreamSession(user, id, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Get('access-logs')
  listAccessLogs(@CurrentUser() user: AuthenticatedUser) {
    return this.cctv.listAccessLogs(user);
  }

  @Get('footage-requests')
  listFootageRequests(@CurrentUser() user: AuthenticatedUser) {
    return this.cctv.listFootageRequests(user);
  }

  @RequirePermissions('cctv:footage:request')
  @Post('footage-requests')
  createFootageRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createFootageRequestSchema, body);
    return this.cctv.createFootageRequest(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('cctv:footage:review')
  @Patch('footage-requests/:id/review')
  reviewFootageRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(reviewFootageRequestSchema, body);
    return this.cctv.reviewFootageRequest(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Get('footage-requests/:id/download-url')
  getApprovedFootageDownloadUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.cctv.getApprovedFootageDownloadUrl(user, id, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}

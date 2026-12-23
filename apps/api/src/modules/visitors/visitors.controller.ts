import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VisitorInvitationStatus } from '@prisma/client';
import { createVisitorInvitationSchema, validateVisitorSchema } from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { VisitorsService } from './visitors.service';

@ApiTags('Visitor Management')
@ApiBearerAuth()
@Controller('visitors')
export class VisitorsController {
  constructor(private readonly visitors: VisitorsService) {}

  @Get('invitations')
  listInvitations(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: VisitorInvitationStatus,
  ) {
    return this.visitors.listInvitations(user, status);
  }

  @RequirePermissions('visitors:invite:self')
  @Post('invitations')
  createInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createVisitorInvitationSchema, body);
    return this.visitors.createInvitation(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Post('invitations/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancelInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.visitors.cancelInvitation(user, id, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('visitors:verify')
  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validateVisitor(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(validateVisitorSchema, body);
    return this.visitors.validateVisitorQr(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('visitors:verify')
  @Post(':id/check-in')
  @HttpCode(HttpStatus.OK)
  checkIn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.visitors.recordPresenceEvent(user, id, 'CHECK_IN', {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('visitors:verify')
  @Post(':id/check-out')
  @HttpCode(HttpStatus.OK)
  checkOut(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.visitors.recordPresenceEvent(user, id, 'CHECK_OUT', {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}

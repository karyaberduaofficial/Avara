import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MaintenanceTicketStatus } from '@prisma/client';
import {
  assignMaintenanceTicketSchema,
  createMaintenanceTicketSchema,
  updateMaintenanceTicketSchema,
  uploadAttachmentSchema,
} from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { MaintenanceService } from './maintenance.service';

@ApiTags('Maintenance & Work Orders')
@ApiBearerAuth()
@Controller()
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @RequirePermissions('maintenance:read:scoped')
  @Get('maintenance/tickets')
  listTickets(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: MaintenanceTicketStatus,
  ) {
    return this.maintenance.listTickets(user, status);
  }

  @RequirePermissions('maintenance:manage')
  @Get('maintenance/technicians')
  listTechnicians() {
    return this.maintenance.listTechnicians();
  }

  @RequirePermissions('maintenance:read:scoped')
  @Get('maintenance/tickets/:id')
  getTicket(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.maintenance.getTicketDetail(user, id);
  }

  @RequirePermissions('maintenance:create:scoped')
  @Post('maintenance/tickets')
  createTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createMaintenanceTicketSchema, body);
    return this.maintenance.createTicket(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('maintenance:manage')
  @Post('maintenance/tickets/:id/assign')
  @HttpCode(HttpStatus.OK)
  assignTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(assignMaintenanceTicketSchema, body);
    return this.maintenance.assignTicket(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('maintenance:read:scoped')
  @Patch('maintenance/tickets/:id')
  updateTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(updateMaintenanceTicketSchema, body);
    return this.maintenance.updateTicket(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('maintenance:read:scoped')
  @Post('maintenance/tickets/:id/attachments')
  uploadAttachment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(uploadAttachmentSchema, body);
    return this.maintenance.uploadAttachment(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('maintenance:read:scoped')
  @Get('maintenance/tickets/:id/attachments/:attachmentId/url')
  getAttachmentUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.maintenance.getAttachmentSignedUrl(user, id, attachmentId);
  }

  @RequirePermissions('devices:read:scoped')
  @Get('devices/:deviceId/maintenance-history')
  getDeviceHistory(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.maintenance.getDeviceMaintenanceHistory(user, deviceId);
  }
}

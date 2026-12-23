import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { LeaseStatus } from '@prisma/client';
import { createLeaseSchema, terminateLeaseSchema } from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { LeasesService } from './leases.service';

@ApiTags('Leases & Occupancy')
@ApiBearerAuth()
@Controller('leases')
export class LeasesController {
  constructor(private readonly leasesService: LeasesService) {}

  @RequirePermissions('leases:read:scoped')
  @Get()
  listLeases(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: LeaseStatus,
  ) {
    return this.leasesService.listLeases(user, status);
  }

  @RequirePermissions('leases:manage')
  @Post()
  createLease(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createLeaseSchema, body);
    return this.leasesService.createLease(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('leases:manage')
  @Post(':id/terminate')
  @HttpCode(HttpStatus.OK)
  terminateLease(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(terminateLeaseSchema, body);
    return this.leasesService.terminateLease(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('leases:manage')
  @Post('expire-overdue')
  @HttpCode(HttpStatus.OK)
  expireOverdue(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.leasesService.expireOverdueLeases(user, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}

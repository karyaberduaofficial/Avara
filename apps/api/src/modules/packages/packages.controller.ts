import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PackageStatus } from '@prisma/client';
import { createPackageSchema, verifyPackagePickupSchema } from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { PackagesService } from './packages.service';

@ApiTags('Package Management')
@ApiBearerAuth()
@Controller('packages')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  @RequirePermissions('packages:read:scoped')
  @Get()
  listPackages(@CurrentUser() user: AuthenticatedUser, @Query('status') status?: PackageStatus) {
    return this.packages.listPackages(user, status);
  }

  @RequirePermissions('packages:manage')
  @Post()
  createPackage(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createPackageSchema, body);
    return this.packages.createPackage(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('packages:read:scoped')
  @Get(':id/photo-url')
  getPhotoUrl(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.packages.getPackagePhotoSignedUrl(user, id);
  }

  @RequirePermissions('packages:pickup:issue:scoped')
  @Post(':id/pickup-token')
  @HttpCode(HttpStatus.OK)
  issuePickupToken(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.packages.issuePickupToken(user, id, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('packages:manage')
  @Post(':id/pickup-token-demo')
  @HttpCode(HttpStatus.OK)
  issueDemoPickupToken(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.packages.issueSimulatorDemoPickupToken(user, id, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('packages:manage')
  @Post(':id/pickup/verify')
  @HttpCode(HttpStatus.OK)
  verifyPickup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = parseOrThrow(verifyPackagePickupSchema, body);
    return this.packages.verifyPickupToken(user, id, parsed);
  }

  @RequirePermissions('packages:manage')
  @Post(':id/pickup/confirm')
  @HttpCode(HttpStatus.OK)
  confirmPickup(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(verifyPackagePickupSchema, body);
    return this.packages.confirmPickup(user, id, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { OccupancyMode } from '@prisma/client';
import {
  createUnitSchema,
  inviteFamilyMemberSchema,
  updateUnitSchema,
} from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { UnitsService } from './units.service';

@ApiTags('Buildings & Units')
@ApiBearerAuth()
@Controller()
export class UnitsController {
  constructor(private readonly unitsService: UnitsService) {}

  @RequirePermissions('units:read:scoped')
  @Get('buildings/current')
  getBuildingStructure() {
    return this.unitsService.getBuildingStructure();
  }

  @RequirePermissions('units:read:scoped')
  @Get('units')
  listUnits(
    @CurrentUser() user: AuthenticatedUser,
    @Query('occupancyMode') occupancyMode?: OccupancyMode,
  ) {
    return this.unitsService.listUnits(user, { occupancyMode });
  }

  @RequirePermissions('units:manage')
  @Post('units')
  createUnit(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createUnitSchema, body);
    return this.unitsService.createUnit(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('units:read:scoped')
  @Get('units/:unitId')
  getUnitDetail(@CurrentUser() user: AuthenticatedUser, @Param('unitId') unitId: string) {
    return this.unitsService.getUnitDetail(user, unitId);
  }

  @RequirePermissions('units:manage')
  @Patch('units/:unitId')
  updateUnit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('unitId') unitId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(updateUnitSchema, body);
    return this.unitsService.updateUnit(user, unitId, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('units:read:scoped')
  @Get('units/:unitId/members')
  getUnitMembers(@CurrentUser() user: AuthenticatedUser, @Param('unitId') unitId: string) {
    return this.unitsService.getUnitMembers(user, unitId);
  }

  @RequirePermissions('units:read:scoped')
  @Get('units/:unitId/history')
  getUnitHistory(@CurrentUser() user: AuthenticatedUser, @Param('unitId') unitId: string) {
    return this.unitsService.getUnitHistory(user, unitId);
  }

  @Post('units/:unitId/members/invitations')
  inviteFamilyMember(
    @CurrentUser() user: AuthenticatedUser,
    @Param('unitId') unitId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(inviteFamilyMemberSchema, body);
    return this.unitsService.inviteFamilyMember(user, unitId, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Delete('unit-relationships/:id')
  revokeRelationship(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.unitsService.revokeRelationship(user, id, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}

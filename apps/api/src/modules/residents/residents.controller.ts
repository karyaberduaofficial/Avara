import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { updateProfileSchema } from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { ResidentsService } from './residents.service';

@ApiTags('Residents & Profile')
@ApiBearerAuth()
@Controller()
export class ResidentsController {
  constructor(private readonly residentsService: ResidentsService) {}

  @Get('resident/profile')
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.residentsService.getProfile(user);
  }

  @Patch('resident/profile')
  updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(updateProfileSchema, body);
    return this.residentsService.updateProfile(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @Get('resident/units')
  listResidentUnits(@CurrentUser() user: AuthenticatedUser) {
    return this.residentsService.listResidentUnits(user);
  }

  @RequirePermissions('residents:read:scoped')
  @Get('residents')
  listResidents(@CurrentUser() user: AuthenticatedUser) {
    return this.residentsService.listAllUsersForManagement(user);
  }
}

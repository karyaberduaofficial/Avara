import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { updateProfileSchema } from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { ResidentsService } from './residents.service';

const deactivateAccountSchema = z.object({
  password: z.string().min(8).max(128),
  reason: z.string().trim().max(500).optional(),
});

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

  @Post('resident/account/deactivate')
  @HttpCode(HttpStatus.OK)
  deactivateAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(deactivateAccountSchema, body);
    return this.residentsService.deactivateOwnAccount(user, parsed.password, parsed.reason, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}

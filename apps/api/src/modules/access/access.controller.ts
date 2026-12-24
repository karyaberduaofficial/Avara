import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  createCredentialSchema,
  emergencyAccessSchema,
  issueQrSchema,
  provisionNfcSchema,
  validateQrSchema,
} from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  Public,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { AccessService } from './access.service';

@ApiTags('Smart Door Access')
@Controller('access')
export class AccessController {
  constructor(private readonly accessService: AccessService) {}

  @ApiBearerAuth()
  @Get('points')
  listPoints(@CurrentUser() user: AuthenticatedUser) {
    return this.accessService.listAccessPoints(user);
  }

  @ApiBearerAuth()
  @Get('credentials')
  listCredentials(@CurrentUser() user: AuthenticatedUser) {
    return this.accessService.listCredentials(user);
  }

  @ApiBearerAuth()
  @RequirePermissions('credentials:manage')
  @Post('credentials')
  createCredential(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(createCredentialSchema, body);
    return this.accessService.createCredential(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @RequirePermissions('credentials:manage')
  @Post('nfc/provision')
  provisionNfc(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(provisionNfcSchema, body);
    return this.accessService.provisionNfc(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @Delete('credentials/:id')
  revokeCredential(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query('reason') reason: string | undefined,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.accessService.revokeCredential(user, id, reason, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @Post('qr/issue')
  @HttpCode(HttpStatus.OK)
  issueQr(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(issueQrSchema, body);
    return this.accessService.issueDynamicQr(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @RequirePermissions('credentials:manage')
  @Post('qr/issue-demo')
  @HttpCode(HttpStatus.OK)
  issueDemoQr(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(issueQrSchema, body);
    return this.accessService.issueSimulatorDemoQr(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  /**
   * Called by registered Access Controller / QR Scanner Gateway or Simulator.
   * Authenticated via registered controllerDeviceId + Redis rate limiting + atomic QR verification.
   */
  @Public()
  @Post('qr/validate')
  @HttpCode(HttpStatus.OK)
  validateQr(
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(validateQrSchema, body);
    return this.accessService.validateQr(parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @RequirePermissions('access:emergency:execute')
  @Post('emergency')
  @HttpCode(HttpStatus.OK)
  executeEmergency(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(emergencyAccessSchema, body);
    return this.accessService.executeEmergencyAccess(user, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @ApiBearerAuth()
  @Get('events')
  listEvents(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: string) {
    return this.accessService.listAccessEvents(user, limit ? Number(limit) : 30);
  }
}

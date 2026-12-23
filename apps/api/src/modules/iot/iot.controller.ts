import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DeviceCategory, DeviceLifecycleStatus } from '@prisma/client';
import {
  deviceCommandSchema,
  updateDeviceStatusSchema,
  updateSceneSchema,
} from '@avara/shared-types';
import type { FastifyRequest } from 'fastify';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { parseOrThrow } from '../../common/validation/zod-helper';
import { IotService } from './iot.service';

@ApiTags('IoT & Room Control')
@ApiBearerAuth()
@Controller()
export class IotController {
  constructor(private readonly iotService: IotService) {}

  @RequirePermissions('devices:read:scoped')
  @Get('devices')
  listAllDevices(
    @CurrentUser() user: AuthenticatedUser,
    @Query('category') category?: DeviceCategory,
    @Query('status') status?: DeviceLifecycleStatus,
  ) {
    return this.iotService.listAllDevices(user, { category, status });
  }

  @RequirePermissions('devices:read:scoped')
  @Get('units/:unitId/devices')
  listUnitDevices(@CurrentUser() user: AuthenticatedUser, @Param('unitId') unitId: string) {
    return this.iotService.listUnitDevices(user, unitId);
  }

  @RequirePermissions('devices:read:scoped')
  @Get('devices/:deviceId')
  getDeviceDetail(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.iotService.getDeviceDetail(user, deviceId);
  }

  @RequirePermissions('devices:read:scoped')
  @Get('devices/:deviceId/state')
  getDeviceState(@CurrentUser() user: AuthenticatedUser, @Param('deviceId') deviceId: string) {
    return this.iotService.getDeviceState(user, deviceId);
  }

  @RequirePermissions('devices:manage')
  @Patch('devices/:deviceId/status')
  updateDeviceStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId') deviceId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(updateDeviceStatusSchema, body);
    return this.iotService.updateDeviceStatus(user, deviceId, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('devices:control:scoped')
  @Post('devices/:deviceId/commands')
  @HttpCode(HttpStatus.OK)
  sendCommand(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId') deviceId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(deviceCommandSchema, body);
    return this.iotService.sendCommand(user, deviceId, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('devices:read:scoped')
  @Get('devices/:deviceId/commands/:commandId')
  getCommandStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId') deviceId: string,
    @Param('commandId') commandId: string,
  ) {
    return this.iotService.getCommandStatus(user, deviceId, commandId);
  }

  @RequirePermissions('devices:read:scoped')
  @Get('units/:unitId/scenes')
  listUnitScenes(@CurrentUser() user: AuthenticatedUser, @Param('unitId') unitId: string) {
    return this.iotService.listUnitScenes(user, unitId);
  }

  @RequirePermissions('devices:control:scoped')
  @Patch('units/:unitId/scenes/:sceneId')
  updateScene(
    @CurrentUser() user: AuthenticatedUser,
    @Param('unitId') unitId: string,
    @Param('sceneId') sceneId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    const parsed = parseOrThrow(updateSceneSchema, body);
    return this.iotService.updateScene(user, unitId, sceneId, parsed, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }

  @RequirePermissions('devices:control:scoped')
  @Post('units/:unitId/scenes/:sceneId/execute')
  @HttpCode(HttpStatus.OK)
  executeScene(
    @CurrentUser() user: AuthenticatedUser,
    @Param('unitId') unitId: string,
    @Param('sceneId') sceneId: string,
    @Req() req: FastifyRequest & { avaraRequestId?: string },
  ) {
    return this.iotService.executeScene(user, unitId, sceneId, {
      ipAddress: req.ip,
      requestId: req.avaraRequestId,
    });
  }
}

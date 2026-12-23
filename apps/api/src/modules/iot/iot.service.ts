import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditResult,
  DeviceCategory,
  DeviceCommandStatus,
  DeviceLifecycleStatus,
  Prisma,
} from '@prisma/client';
import type {
  DeviceCommandInput,
  UpdateDeviceStatusInput,
  UpdateSceneInput,
} from '@avara/shared-types';
import { generateOpaqueToken } from '../../common/crypto/crypto.util';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MqttBridgeService } from './mqtt-bridge.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class IotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly mqttBridge: MqttBridgeService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  private isStaffManager(user: AuthenticatedUser): boolean {
    return (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('TECHNICIAN') ||
      user.roles.includes('SECURITY')
    );
  }

  async listAllDevices(
    user: AuthenticatedUser,
    filters: { category?: DeviceCategory; status?: DeviceLifecycleStatus },
  ) {
    const staffAll = this.isStaffManager(user);
    const devices = await this.prisma.device.findMany({
      where: {
        ...(filters.category ? { category: filters.category } : {}),
        ...(filters.status ? { lifecycleStatus: filters.status } : {}),
        ...(!staffAll ? { unitId: { in: user.unitIds } } : {}),
      },
      orderBy: [{ unitId: 'asc' }, { deviceCode: 'asc' }],
      include: {
        unit: { select: { id: true, unitCode: true, occupancyMode: true } },
        area: { select: { id: true, code: true, name: true } },
        capabilities: { select: { capabilityKey: true } },
        states: { orderBy: { reportedAt: 'desc' }, take: 1 },
        commands: { orderBy: { requestedAt: 'desc' }, take: 1 },
      },
    });

    return {
      mqttHealth: this.mqttBridge.getHealth(),
      devices: devices.map((d) => ({
        id: d.id,
        deviceCode: d.deviceCode,
        name: d.name,
        category: d.category,
        integrationMode: d.integrationMode,
        vendor: d.vendor,
        model: d.model,
        lifecycleStatus: d.lifecycleStatus,
        isSafetyCritical: d.isSafetyCritical,
        hasDoorSensor: d.hasDoorSensor,
        lastSeenAt: d.lastSeenAt,
        unit: d.unit,
        area: d.area,
        capabilities: d.capabilities.map((c) => c.capabilityKey),
        latestState: d.states[0]?.stateJson ?? {},
        latestStateAt: d.states[0]?.reportedAt ?? null,
        lastCommand: d.commands[0] ?? null,
      })),
    };
  }

  async listUnitDevices(user: AuthenticatedUser, unitId: string) {
    await this.resourceScope.assertUnitAccess(user, unitId, 'READ_SUMMARY');

    const devices = await this.prisma.device.findMany({
      where: { unitId, category: { not: DeviceCategory.ACCESS } },
      orderBy: { deviceCode: 'asc' },
      include: {
        capabilities: { select: { capabilityKey: true } },
        states: { orderBy: { reportedAt: 'desc' }, take: 1 },
        commands: { orderBy: { requestedAt: 'desc' }, take: 1 },
      },
    });

    return devices.map((d) => ({
      id: d.id,
      deviceCode: d.deviceCode,
      name: d.name,
      category: d.category,
      integrationMode: d.integrationMode,
      lifecycleStatus: d.lifecycleStatus,
      isSafetyCritical: d.isSafetyCritical,
      lastSeenAt: d.lastSeenAt,
      capabilities: d.capabilities.map((c) => c.capabilityKey),
      latestState: d.states[0]?.stateJson ?? {},
      latestStateAt: d.states[0]?.reportedAt ?? null,
      lastCommand: d.commands[0] ?? null,
    }));
  }

  async getDeviceDetail(user: AuthenticatedUser, deviceId: string) {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      include: {
        capabilities: true,
        states: { orderBy: { reportedAt: 'desc' }, take: 5 },
        commands: { orderBy: { requestedAt: 'desc' }, take: 10 },
      },
    });
    if (!device) {
      throw new AvaraException('NOT_FOUND', 'Perangkat tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (device.unitId && !this.isStaffManager(user)) {
      await this.resourceScope.assertUnitAccess(user, device.unitId, 'READ_SUMMARY');
    }
    return device;
  }

  async getDeviceState(user: AuthenticatedUser, deviceId: string) {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      include: { states: { orderBy: { reportedAt: 'desc' }, take: 1 } },
    });
    if (!device) {
      throw new AvaraException('NOT_FOUND', 'Perangkat tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (device.unitId && !this.isStaffManager(user)) {
      await this.resourceScope.assertUnitAccess(user, device.unitId, 'READ_SUMMARY');
    }
    return {
      deviceId: device.id,
      deviceCode: device.deviceCode,
      integrationMode: device.integrationMode,
      lifecycleStatus: device.lifecycleStatus,
      state: device.states[0]?.stateJson ?? {},
      reportedAt: device.states[0]?.reportedAt ?? null,
      lastSeenAt: device.lastSeenAt,
    };
  }

  async updateDeviceStatus(
    user: AuthenticatedUser,
    deviceId: string,
    input: UpdateDeviceStatusInput,
    meta: RequestMeta,
  ) {
    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      include: { states: { orderBy: { reportedAt: 'desc' }, take: 1 } },
    });
    if (!device) {
      throw new AvaraException('NOT_FOUND', 'Perangkat tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.device.update({
      where: { id: device.id },
      data: {
        lifecycleStatus: input.lifecycleStatus as DeviceLifecycleStatus,
        ...(input.lifecycleStatus === 'ONLINE' ? { lastSeenAt: new Date() } : {}),
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'DEVICE_LIFECYCLE_STATUS_UPDATED',
      resourceType: 'DEVICE',
      resourceId: device.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        deviceCode: device.deviceCode,
        previousStatus: device.lifecycleStatus,
        nextStatus: updated.lifecycleStatus,
      },
    });

    this.realtime.emitDeviceState({
      deviceId: device.id,
      deviceCode: device.deviceCode,
      unitId: device.unitId,
      integrationMode: device.integrationMode,
      lifecycleStatus: updated.lifecycleStatus,
      state: (device.states[0]?.stateJson as Record<string, unknown>) ?? {},
      reportedAt: new Date().toISOString(),
    });

    return updated;
  }

  /**
   * FR-IOT-002, FR-IOT-003, FR-IOT-004, FR-IOT-007, FR-IOT-008:
   * - Idempotent via unique idempotencyKey
   * - Enforces unit scope & TENANT_OCCUPIED privacy (ADR-003)
   * - Protects safety-critical devices (403 SAFETY_DEVICE_PROTECTED)
   * - Never fakes success when device is OFFLINE (503 DEVICE_OFFLINE)
   */
  async sendCommand(
    user: AuthenticatedUser,
    deviceId: string,
    input: DeviceCommandInput,
    meta: RequestMeta,
  ) {
    const existingIdem = await this.prisma.deviceCommand.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existingIdem) {
      if (existingIdem.deviceId !== deviceId || existingIdem.requestedBy !== user.id) {
        throw new AvaraException(
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key sudah digunakan untuk perintah lain.',
          HttpStatus.CONFLICT,
        );
      }
      return { ...existingIdem, deduplicated: true };
    }

    const device = await this.prisma.device.findUnique({
      where: { id: deviceId },
      include: {
        building: { select: { code: true } },
        capabilities: { select: { capabilityKey: true } },
      },
    });
    if (!device) {
      throw new AvaraException('NOT_FOUND', 'Perangkat tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    // 5-Layer Resource & Occupancy Mode Authorization
    if (device.unitId) {
      if (!this.isStaffManager(user)) {
        await this.resourceScope.assertUnitAccess(user, device.unitId, 'ROOM_CONTROL');
      }
    } else if (!this.isStaffManager(user)) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak berwenang mengontrol perangkat area umum.',
        HttpStatus.FORBIDDEN,
      );
    }

    // FR-IOT-007: Safety-critical device protection
    if (device.isSafetyCritical) {
      await this.audit.record({
        actorId: user.id,
        action: 'DEVICE_COMMAND_SAFETY_BLOCKED',
        resourceType: 'DEVICE',
        resourceId: device.id,
        result: AuditResult.DENIED,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        metadata: { deviceCode: device.deviceCode, command: input.command },
      });
      throw new AvaraException(
        'SAFETY_DEVICE_PROTECTED',
        'Perangkat keselamatan (smoke/leak sensor) tidak boleh dimatikan atau dikontrol secara manual.',
        HttpStatus.FORBIDDEN,
      );
    }

    // Capability validation
    const capKeys = device.capabilities.map((c) => c.capabilityKey);
    if (capKeys.length > 0 && !capKeys.includes(input.command)) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `Perintah "${input.command}" tidak didukung perangkat ini (didukung: ${capKeys.join(', ')}).`,
        HttpStatus.BAD_REQUEST,
      );
    }

    // FR-IOT-003 / FR-IOT-004: Honest offline rejection (never pretend command succeeded!)
    if (
      device.lifecycleStatus === DeviceLifecycleStatus.OFFLINE ||
      device.lifecycleStatus === DeviceLifecycleStatus.ERROR ||
      device.lifecycleStatus === DeviceLifecycleStatus.MAINTENANCE
    ) {
      const failedCmd = await this.prisma.deviceCommand.create({
        data: {
          deviceId: device.id,
          requestedBy: user.id,
          command: input.command,
          payload: input.payload as Prisma.InputJsonValue,
          idempotencyKey: input.idempotencyKey,
          status: DeviceCommandStatus.FAILED,
          reasonCode: 'DEVICE_OFFLINE',
          completedAt: new Date(),
        },
      });
      await this.audit.record({
        actorId: user.id,
        action: 'DEVICE_COMMAND_OFFLINE_FAILED',
        resourceType: 'DEVICE',
        resourceId: device.id,
        result: AuditResult.FAILURE,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        metadata: { deviceCode: device.deviceCode, commandId: failedCmd.id, lifecycleStatus: device.lifecycleStatus },
      });
      throw new AvaraException(
        'DEVICE_OFFLINE',
        `Perangkat "${device.name}" sedang berstatus ${device.lifecycleStatus}. Perintah tidak dapat dijalankan.`,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const created = await this.prisma.deviceCommand.create({
      data: {
        deviceId: device.id,
        requestedBy: user.id,
        command: input.command,
        payload: input.payload as Prisma.InputJsonValue,
        idempotencyKey: input.idempotencyKey,
        status: DeviceCommandStatus.QUEUED,
      },
    });

    const outcome = await this.mqttBridge.publishAndAwaitCommand({
      buildingCode: device.building.code,
      deviceCode: device.deviceCode,
      deviceId: device.id,
      unitId: device.unitId,
      message: {
        commandId: created.id,
        deviceId: device.deviceCode,
        command: input.command,
        payload: input.payload,
        issuedAtUtc: created.requestedAt.toISOString(),
        idempotencyKey: input.idempotencyKey,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'DEVICE_COMMAND_EXECUTED',
      resourceType: 'DEVICE',
      resourceId: device.id,
      result: outcome.status === DeviceCommandStatus.SUCCEEDED ? AuditResult.SUCCESS : AuditResult.FAILURE,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        deviceCode: device.deviceCode,
        commandId: created.id,
        command: input.command,
        finalStatus: outcome.status,
        reasonCode: outcome.reasonCode ?? null,
      },
    });

    const latest = await this.prisma.deviceCommand.findUnique({ where: { id: created.id } });
    return { ...latest, deduplicated: false };
  }

  async getCommandStatus(user: AuthenticatedUser, deviceId: string, commandId: string) {
    const cmd = await this.prisma.deviceCommand.findFirst({
      where: { id: commandId, deviceId },
      include: { device: { select: { unitId: true } } },
    });
    if (!cmd) {
      throw new AvaraException('NOT_FOUND', 'Perintah perangkat tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (cmd.device.unitId && !this.isStaffManager(user)) {
      await this.resourceScope.assertUnitAccess(user, cmd.device.unitId, 'READ_SUMMARY');
    }
    return cmd;
  }

  async listUnitScenes(user: AuthenticatedUser, unitId: string) {
    await this.resourceScope.assertUnitAccess(user, unitId, 'READ_SUMMARY');
    return this.prisma.scene.findMany({
      where: { unitId },
      orderBy: { sceneKey: 'asc' },
      include: {
        actions: {
          orderBy: { sequence: 'asc' },
          include: {
            device: {
              select: {
                id: true,
                deviceCode: true,
                name: true,
                lifecycleStatus: true,
                isSafetyCritical: true,
              },
            },
          },
        },
      },
    });
  }

  /**
   * FR-IOT-006 & FR-IOT-007: Configure devices in a scene while strictly rejecting safety devices.
   */
  async updateScene(
    user: AuthenticatedUser,
    unitId: string,
    sceneId: string,
    input: UpdateSceneInput,
    meta: RequestMeta,
  ) {
    await this.resourceScope.assertUnitAccess(user, unitId, 'ROOM_CONTROL');
    const scene = await this.prisma.scene.findFirst({ where: { id: sceneId, unitId } });
    if (!scene) {
      throw new AvaraException('NOT_FOUND', 'Scene tidak ditemukan pada unit ini.', HttpStatus.NOT_FOUND);
    }

    if (input.actions && input.actions.length > 0) {
      const targetDeviceIds = [...new Set(input.actions.map((a) => a.deviceId))];
      const devices = await this.prisma.device.findMany({
        where: { id: { in: targetDeviceIds } },
      });
      if (devices.length !== targetDeviceIds.length) {
        throw new AvaraException('NOT_FOUND', 'Salah satu perangkat pada scene tidak ditemukan.', HttpStatus.NOT_FOUND);
      }
      for (const dev of devices) {
        if (dev.unitId !== unitId) {
          throw new AvaraException(
            'ACCESS_DENIED',
            'Scene hanya boleh memuat perangkat milik unit yang sama.',
            HttpStatus.FORBIDDEN,
          );
        }
        if (dev.isSafetyCritical) {
          throw new AvaraException(
            'SAFETY_DEVICE_PROTECTED',
            `Perangkat keselamatan "${dev.name}" dilarang dimasukkan ke dalam scene penghuni (FR-IOT-007).`,
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (input.actions) {
        await tx.sceneAction.deleteMany({ where: { sceneId: scene.id } });
        for (const a of input.actions) {
          await tx.sceneAction.create({
            data: {
              sceneId: scene.id,
              deviceId: a.deviceId,
              command: a.command,
              payload: a.payload as Prisma.InputJsonValue,
              sequence: a.sequence,
            },
          });
        }
      }
      return tx.scene.update({
        where: { id: scene.id },
        data: { ...(input.name ? { name: input.name } : {}) },
        include: { actions: { orderBy: { sequence: 'asc' } } },
      });
    });

    await this.audit.record({
      actorId: user.id,
      action: 'SCENE_UPDATED',
      resourceType: 'SCENE',
      resourceId: scene.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { unitId, sceneKey: scene.sceneKey },
    });

    return updated;
  }

  /**
   * FR-IOT-005 & FR-IOT-007: Execute scene across unit devices, protecting safety sensors & reporting offline accurately.
   */
  async executeScene(
    user: AuthenticatedUser,
    unitId: string,
    sceneId: string,
    meta: RequestMeta,
  ) {
    await this.resourceScope.assertUnitAccess(user, unitId, 'ROOM_CONTROL');
    const scene = await this.prisma.scene.findFirst({
      where: { id: sceneId, unitId },
      include: {
        actions: {
          orderBy: { sequence: 'asc' },
          include: { device: true },
        },
      },
    });
    if (!scene) {
      throw new AvaraException('NOT_FOUND', 'Scene tidak ditemukan pada unit ini.', HttpStatus.NOT_FOUND);
    }

    const results: Array<{
      deviceId: string;
      deviceCode: string;
      command: string;
      status: string;
      reason?: string;
    }> = [];

    for (const action of scene.actions) {
      if (action.device.isSafetyCritical) {
        results.push({
          deviceId: action.deviceId,
          deviceCode: action.device.deviceCode,
          command: action.command,
          status: 'SKIPPED_SAFETY_PROTECTED',
          reason: 'Perangkat keselamatan dikecualikan dari eksekusi scene.',
        });
        continue;
      }

      try {
        const cmdRes = await this.sendCommand(
          user,
          action.deviceId,
          {
            command: action.command,
            payload: (action.payload as Record<string, unknown>) ?? {},
            idempotencyKey: `scene_${scene.sceneKey}_${action.deviceId}_${generateOpaqueToken(8)}`,
          },
          meta,
        );
        results.push({
          deviceId: action.deviceId,
          deviceCode: action.device.deviceCode,
          command: action.command,
          status: cmdRes?.status ?? 'UNKNOWN',
        });
      } catch (err) {
        results.push({
          deviceId: action.deviceId,
          deviceCode: action.device.deviceCode,
          command: action.command,
          status: 'FAILED',
          reason: err instanceof Error ? err.message : 'Gagal mengeksekusi perintah perangkat.',
        });
      }
    }

    await this.audit.record({
      actorId: user.id,
      action: 'SCENE_EXECUTED',
      resourceType: 'SCENE',
      resourceId: scene.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { unitId, sceneKey: scene.sceneKey, results },
    });

    return {
      sceneId: scene.id,
      sceneKey: scene.sceneKey,
      name: scene.name,
      executedAtUtc: new Date().toISOString(),
      results,
    };
  }
}

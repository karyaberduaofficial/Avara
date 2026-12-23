import { Injectable } from '@nestjs/common';
import type {
  DoorCommandProgress,
  IntegrationMode,
  SmartLockAdapter,
} from '@avara/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';

/**
 * Simulated Smart Lock Adapter implementing the exact same SmartLockAdapter contract
 * as future physical vendors (OD-01).
 *
 * Honest State Rule (FR-ACC-013 / ADR-006):
 * - If device is OFFLINE/ERROR -> returns FAILED (never fakes unlock success).
 * - If hasDoorSensor === false -> stops at DEVICE_ACKNOWLEDGED (never claims DOOR_OPEN_CONFIRMED).
 * - Only when hasDoorSensor === true -> progresses to DOOR_OPEN_CONFIRMED.
 */
@Injectable()
export class SimulatedSmartLockAdapter implements SmartLockAdapter {
  public readonly integrationMode: IntegrationMode = 'SIMULATED';

  constructor(private readonly prisma: PrismaService) {}

  async sendUnlockCommand(params: {
    deviceId: string;
    accessPointId: string;
    commandId: string;
    durationSeconds?: number;
  }): Promise<{
    progress: DoorCommandProgress;
    hasDoorSensor: boolean;
    acknowledgedAtUtc: string;
  }> {
    const device = await this.prisma.device.findUnique({
      where: { id: params.deviceId },
      select: { id: true, lifecycleStatus: true, hasDoorSensor: true },
    });

    const nowIso = new Date().toISOString();
    if (!device || device.lifecycleStatus === 'OFFLINE' || device.lifecycleStatus === 'ERROR') {
      return {
        progress: 'FAILED',
        hasDoorSensor: device?.hasDoorSensor ?? false,
        acknowledgedAtUtc: nowIso,
      };
    }

    await this.prisma.device.update({
      where: { id: device.id },
      data: { lastSeenAt: new Date() },
    });

    const progress: DoorCommandProgress = device.hasDoorSensor
      ? 'DOOR_OPEN_CONFIRMED'
      : 'DEVICE_ACKNOWLEDGED';

    return {
      progress,
      hasDoorSensor: device.hasDoorSensor,
      acknowledgedAtUtc: nowIso,
    };
  }
}

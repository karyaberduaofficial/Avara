import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { IotService } from './iot.service';

describe('IotService — Safety Protection, Offline Honesty & Idempotency (FR-IOT-001..008)', () => {
  const tenantUser: AuthenticatedUser = {
    id: 'tenant-1',
    email: 'tenant@avara-demo.id',
    fullName: 'Tenant Demo',
    sessionId: 'sid-1',
    roles: ['TENANT'],
    permissions: ['devices:read:scoped', 'devices:control:scoped'],
    unitIds: ['unit-12a'],
  };

  it('blocks manual command on safety-critical sensor (FR-IOT-007)', async () => {
    const prismaMock = {
      deviceCommand: { findUnique: vi.fn().mockResolvedValue(null) },
      device: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'smk-1',
          deviceCode: 'SMK-12A-SAF',
          name: 'Smoke Detector',
          unitId: 'unit-12a',
          isSafetyCritical: true,
          lifecycleStatus: 'ONLINE',
          building: { code: 'AVARA-RES-01' },
          capabilities: [{ capabilityKey: 'READ_ONLY' }],
        }),
      },
    };
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const svc = new IotService(
      prismaMock as never,
      { assertUnitAccess: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      { record: auditRecord } as never,
      {} as never,
    );

    await expect(
      svc.sendCommand(
        tenantUser,
        'smk-1',
        { command: 'SET_POWER', payload: { value: false }, idempotencyKey: 'idem-safety-0001' },
        {},
      ),
    ).rejects.toMatchObject({ code: 'SAFETY_DEVICE_PROTECTED' });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'DEVICE_COMMAND_SAFETY_BLOCKED' }),
    );
  });

  it('rejects command honestly with DEVICE_OFFLINE when device is offline (FR-IOT-003)', async () => {
    const prismaMock = {
      deviceCommand: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'cmd-fail' }),
      },
      device: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'curt-1',
          deviceCode: 'CURT-12A-BL',
          name: 'Smart Curtain',
          unitId: 'unit-12a',
          isSafetyCritical: false,
          lifecycleStatus: 'OFFLINE',
          building: { code: 'AVARA-RES-01' },
          capabilities: [{ capabilityKey: 'SET_POSITION' }],
        }),
      },
    };
    const svc = new IotService(
      prismaMock as never,
      { assertUnitAccess: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      { record: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
    );

    await expect(
      svc.sendCommand(
        tenantUser,
        'curt-1',
        { command: 'SET_POSITION', payload: { value: 100 }, idempotencyKey: 'idem-offline-0001' },
        {},
      ),
    ).rejects.toMatchObject({ code: 'DEVICE_OFFLINE' });
  });

  it('blocks adding a safety-critical device into a unit scene (FR-IOT-007)', async () => {
    const prismaMock = {
      scene: { findFirst: vi.fn().mockResolvedValue({ id: 'sc-1', unitId: 'unit-12a', sceneKey: 'LEAVING' }) },
      device: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'smk-1', unitId: 'unit-12a', name: 'Smoke Detector', isSafetyCritical: true },
        ]),
      },
    };
    const svc = new IotService(
      prismaMock as never,
      { assertUnitAccess: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      { record: vi.fn() } as never,
      {} as never,
    );

    await expect(
      svc.updateScene(
        tenantUser,
        'unit-12a',
        'sc-1',
        { actions: [{ deviceId: 'smk-1', command: 'SET_POWER', payload: { value: false }, sequence: 1 }] },
        {},
      ),
    ).rejects.toMatchObject({ code: 'SAFETY_DEVICE_PROTECTED' });
  });
});

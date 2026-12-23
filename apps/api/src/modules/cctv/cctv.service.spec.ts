import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { CctvService } from './cctv.service';

const superAdmin: AuthenticatedUser = {
  id: 'sa-1',
  sessionId: 'sess-sa',
  email: 'superadmin@avara-demo.id',
  fullName: 'Raka Mahendra',
  roles: ['SUPER_ADMIN'],
  permissions: ['cctv:config:manage', 'cctv:footage:review', 'audit:read:all'],
  unitIds: [],
};

const tenant12A: AuthenticatedUser = {
  id: 'ten-12a',
  sessionId: 'sess-ten',
  email: 'tenant.12a@avara-demo.id',
  fullName: 'Nadia Kusuma',
  roles: ['TENANT'],
  permissions: ['cctv:view:private:scoped', 'cctv:footage:request'],
  unitIds: ['unit-12a'],
};

describe('CctvService Privacy Engine (FR-CCTV-001..012)', () => {
  it('blocks SUPER_ADMIN from opening a PRIVATE_UNIT camera stream session', async () => {
    const prisma = {
      camera: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'cam-12a',
          cameraCode: 'CAM-12A-LR',
          cameraName: 'Kamera Ruang Tamu 12A',
          privacyZone: 'PRIVATE_UNIT',
          ownerUnitId: 'unit-12a',
          isActive: true,
        }),
      },
      cameraPermission: { findFirst: vi.fn().mockResolvedValue(null) },
      cctvAccessLog: { create: vi.fn() },
    };
    const svc = new CctvService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { record: vi.fn() } as never,
      {} as never,
    );

    await expect(svc.createStreamSession(superAdmin, 'cam-12a', {})).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
    expect(prisma.cctvAccessLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'SESSION_DENIED', reasonCode: 'PRIVATE_CCTV_PERMISSION_REQUIRED' }),
      }),
    );
  });

  it('blocks Resident from watching COMMON_RESTRICTED camera directly (FR-CCTV-005)', async () => {
    const prisma = {
      camera: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'cam-lobby',
          cameraCode: 'CAM-LOBBY-01',
          cameraName: 'CCTV Main Lobby',
          privacyZone: 'COMMON_RESTRICTED',
          ownerUnitId: null,
          isActive: true,
        }),
      },
      cameraPermission: { findFirst: vi.fn().mockResolvedValue(null) },
      cctvAccessLog: { create: vi.fn() },
    };
    const svc = new CctvService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      { record: vi.fn() } as never,
      {} as never,
    );

    await expect(svc.createStreamSession(tenant12A, 'cam-lobby', {})).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
  });

  it('rejects registering PROHIBITED_PRIVATE cameras at service layer (FR-CCTV-006)', async () => {
    const audit = { record: vi.fn() };
    const svc = new CctvService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      audit as never,
      {} as never,
    );

    await expect(
      svc.registerCamera(
        superAdmin,
        {
          deviceId: 'dev-1',
          cameraName: 'Kamera Toilet',
          privacyZone: 'PROHIBITED_PRIVATE',
          streamSourceRef: 'demo/none.mp4',
        },
        {},
      ),
    ).rejects.toMatchObject({ code: 'PRIVACY_ZONE_PROHIBITED' });
  });
});

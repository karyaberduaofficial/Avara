import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { LeasesService } from './leases.service';

describe('LeasesService — Atomic Cascade Revocation on Lease Termination (FR-RES-005, FR-RES-006)', () => {
  const managerUser: AuthenticatedUser = {
    id: 'mgr-1',
    email: 'manager@avara-demo.id',
    fullName: 'Manager Demo',
    sessionId: 'sid-m',
    roles: ['BUILDING_MANAGER'],
    permissions: ['leases:manage'],
    unitIds: [],
  };

  it('cascades revocation to tenant, derived family members, access grants, and restores occupancyMode', async () => {
    const txMock = {
      lease: { update: vi.fn().mockResolvedValue({}) },
      unitRelationship: {
        updateMany: vi
          .fn()
          .mockResolvedValueOnce({ count: 1 }) // tenant
          .mockResolvedValueOnce({ count: 2 }), // derived family
        findFirst: vi.fn().mockResolvedValue({ id: 'owner-rel' }), // unit still has owner
      },
      accessGrant: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      accessCredential: {
        findMany: vi.fn().mockResolvedValue([{ id: 'cred-1' }]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      qrToken: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      unit: { update: vi.fn().mockResolvedValue({}) },
    };

    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const prismaMock = {
      lease: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'lease-1',
          unitId: 'unit-12a',
          tenantUserId: 'tenant-1',
          status: 'ACTIVE',
          notes: null,
          unit: { id: 'unit-12a', unitCode: '12A' },
        }),
      },
      $transaction: vi.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
    };

    const svc = new LeasesService(prismaMock as never, { record: auditRecord } as never);
    const res = await svc.terminateLease(
      managerUser,
      'lease-1',
      { reason: 'Masa sewa berakhir sesuai kesepakatan' },
      { ipAddress: '127.0.0.1' },
    );

    expect(res.revokedTenantRelationships).toBe(1);
    expect(res.revokedFamilyRelationships).toBe(2);
    expect(res.revokedAccessGrants).toBe(2);
    expect(res.nextOccupancyMode).toBe('OWNER_OCCUPIED');
    expect(txMock.unit.update).toHaveBeenCalledWith({
      where: { id: 'unit-12a' },
      data: { occupancyMode: 'OWNER_OCCUPIED' },
    });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'LEASE_TERMINATED_CASCADED' }),
    );
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../decorators/auth.decorators';
import { ResourceScopeService } from './resource-scope.service';

describe('ResourceScopeService — Anti-IDOR & Occupancy Privacy (ADR-003, FR-RES-008)', () => {
  const unitOwnerUser: AuthenticatedUser = {
    id: 'owner-1',
    email: 'owner@avara-demo.id',
    fullName: 'Owner Demo',
    sessionId: 'sid-1',
    roles: ['UNIT_OWNER'],
    permissions: ['units:read:scoped', 'devices:control:scoped', 'cctv:view:private:scoped'],
    unitIds: ['unit-12a'],
  };

  it('denies resident reading another unit outside their scope (Anti-IDOR)', async () => {
    const prismaMock = {
      unit: {
        findUnique: vi.fn().mockResolvedValue({ id: 'unit-other', occupancyMode: 'OWNER_OCCUPIED', deletedAt: null }),
      },
      unitRelationship: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const svc = new ResourceScopeService(prismaMock as never);

    await expect(svc.assertUnitAccess(unitOwnerUser, 'unit-other', 'READ_SUMMARY')).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
  });

  it('restricts Unit Owner from ROOM_CONTROL and PRIVATE_CCTV when unit is TENANT_OCCUPIED without explicit grant', async () => {
    const prismaMock = {
      unit: {
        findUnique: vi.fn().mockResolvedValue({ id: 'unit-12a', occupancyMode: 'TENANT_OCCUPIED', deletedAt: null }),
      },
      unitRelationship: {
        findMany: vi.fn().mockResolvedValue([{ relationshipType: 'UNIT_OWNER' }]),
      },
      accessGrant: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const svc = new ResourceScopeService(prismaMock as never);

    await expect(svc.assertUnitAccess(unitOwnerUser, 'unit-12a', 'ROOM_CONTROL')).rejects.toMatchObject({
      code: 'OCCUPANCY_RESTRICTED',
    });
    await expect(svc.assertUnitAccess(unitOwnerUser, 'unit-12a', 'PRIVATE_CCTV')).rejects.toMatchObject({
      code: 'OCCUPANCY_RESTRICTED',
    });
    // Summary read remains permitted for the unit owner
    await expect(svc.assertUnitAccess(unitOwnerUser, 'unit-12a', 'READ_SUMMARY')).resolves.toBeUndefined();
  });

  it('denies SUPER_ADMIN automatic access to PRIVATE_CCTV of a resident unit', async () => {
    const superAdmin: AuthenticatedUser = {
      id: 'sa-1',
      email: 'superadmin@avara-demo.id',
      fullName: 'Super Admin',
      sessionId: 'sid-sa',
      roles: ['SUPER_ADMIN'],
      permissions: ['units:manage', 'cctv:config:manage'],
      unitIds: [],
    };
    const prismaMock = {
      unit: {
        findUnique: vi.fn().mockResolvedValue({ id: 'unit-12a', occupancyMode: 'TENANT_OCCUPIED', deletedAt: null }),
      },
      unitRelationship: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const svc = new ResourceScopeService(prismaMock as never);

    await expect(svc.assertUnitAccess(superAdmin, 'unit-12a', 'PRIVATE_CCTV')).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
  });
});

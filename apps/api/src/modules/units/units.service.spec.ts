import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { UnitsService } from './units.service';

describe('UnitsService — Family Access Authorization & Occupancy Rules (FR-FAM-001..003)', () => {
  const familyUser: AuthenticatedUser = {
    id: 'fam-1',
    email: 'family@avara-demo.id',
    fullName: 'Family Demo',
    sessionId: 'sid-f',
    roles: ['FAMILY_MEMBER'],
    permissions: ['units:read:scoped'],
    unitIds: ['unit-12a'],
  };

  const ownerUser: AuthenticatedUser = {
    id: 'owner-1',
    email: 'owner@avara-demo.id',
    fullName: 'Owner Demo',
    sessionId: 'sid-o',
    roles: ['UNIT_OWNER'],
    permissions: ['units:read:scoped'],
    unitIds: ['unit-12a'],
  };

  it('prevents FAMILY_MEMBER from inviting another family member (privilege escalation blocked)', async () => {
    const prismaMock = {
      unit: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'unit-12a',
          buildingId: 'b1',
          unitCode: '12A',
          occupancyMode: 'TENANT_OCCUPIED',
          deletedAt: null,
        }),
      },
      unitRelationship: {
        findMany: vi.fn().mockResolvedValue([{ relationshipType: 'FAMILY_MEMBER' }]),
      },
    };
    const svc = new UnitsService(prismaMock as never, {} as never, { record: vi.fn() } as never);

    await expect(
      svc.inviteFamilyMember(
        familyUser,
        'unit-12a',
        { email: 'other@avara-demo.id', scopes: ['ACCESS_DOOR'] },
        {},
      ),
    ).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  });

  it('prevents UNIT_OWNER from inviting family members while unit is TENANT_OCCUPIED', async () => {
    const prismaMock = {
      unit: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'unit-12a',
          buildingId: 'b1',
          unitCode: '12A',
          occupancyMode: 'TENANT_OCCUPIED',
          deletedAt: null,
        }),
      },
      unitRelationship: {
        findMany: vi.fn().mockResolvedValue([{ relationshipType: 'UNIT_OWNER' }]),
      },
    };
    const svc = new UnitsService(prismaMock as never, {} as never, { record: vi.fn() } as never);

    await expect(
      svc.inviteFamilyMember(
        ownerUser,
        'unit-12a',
        { email: 'relative@avara-demo.id', scopes: ['ACCESS_DOOR'] },
        {},
      ),
    ).rejects.toMatchObject({ code: 'OCCUPANCY_RESTRICTED' });
  });

  it('prevents non-admin resident from revoking a TENANT relationship', async () => {
    const prismaMock = {
      unitRelationship: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'rel-tenant',
          unitId: 'unit-12a',
          userId: 'tenant-1',
          relationshipType: 'TENANT',
          unit: { id: 'unit-12a', unitCode: '12A', occupancyMode: 'TENANT_OCCUPIED' },
        }),
      },
    };
    const svc = new UnitsService(prismaMock as never, {} as never, { record: vi.fn() } as never);

    await expect(svc.revokeRelationship(familyUser, 'rel-tenant', {})).rejects.toMatchObject({
      code: 'ACCESS_DENIED',
    });
  });
});

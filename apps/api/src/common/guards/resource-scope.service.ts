import { HttpStatus, Injectable } from '@nestjs/common';
import type { OccupancyMode } from '@avara/shared-types';
import type { AuthenticatedUser } from '../decorators/auth.decorators';
import { AvaraException } from '../exceptions/avara.exception';
import { PrismaService } from '../prisma/prisma.service';

export type UnitAccessPurpose = 'READ_SUMMARY' | 'PHYSICAL_ACCESS' | 'ROOM_CONTROL' | 'PRIVATE_CCTV';

/**
 * 5-Layer Resource & Occupancy Mode Authorization Engine (ADR-003).
 * Enforces anti-IDOR isolation and restricts Unit Owners from physical entry,
 * room control, or private CCTV while the unit is TENANT_OCCUPIED unless an explicit active grant exists.
 */
@Injectable()
export class ResourceScopeService {
  constructor(private readonly prisma: PrismaService) {}

  async assertUnitAccess(
    user: AuthenticatedUser,
    unitId: string,
    purpose: UnitAccessPurpose,
  ): Promise<void> {
    const unit = await this.prisma.unit.findUnique({
      where: { id: unitId },
      select: { id: true, occupancyMode: true, deletedAt: true },
    });

    if (!unit || unit.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Unit tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    // Staff roles with explicit management permissions may read summary,
    // but NEVER automatically view PRIVATE_CCTV (not even SUPER_ADMIN!).
    const isBuildingStaff =
      user.roles.includes('SUPER_ADMIN') || user.roles.includes('BUILDING_MANAGER');
    if (isBuildingStaff && purpose === 'READ_SUMMARY') {
      return;
    }

    const now = new Date();
    const relationships = await this.prisma.unitRelationship.findMany({
      where: {
        unitId,
        userId: user.id,
        status: 'ACTIVE',
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
    });

    if (relationships.length === 0) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak memiliki relasi aktif dengan unit ini.',
        HttpStatus.FORBIDDEN,
      );
    }

    const isTenantOrFamily = relationships.some(
      (r) => r.relationshipType === 'TENANT' || r.relationshipType === 'FAMILY_MEMBER',
    );
    const isOwnerOnly =
      !isTenantOrFamily && relationships.some((r) => r.relationshipType === 'UNIT_OWNER');

    const occupancy = unit.occupancyMode as OccupancyMode;
    if (
      isOwnerOnly &&
      occupancy === 'TENANT_OCCUPIED' &&
      (purpose === 'PHYSICAL_ACCESS' || purpose === 'ROOM_CONTROL' || purpose === 'PRIVATE_CCTV')
    ) {
      const explicitGrant = await this.prisma.accessGrant.findFirst({
        where: {
          unitId,
          granteeUserId: user.id,
          status: 'ACTIVE',
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          scope: { has: purpose },
        },
      });

      if (!explicitGrant) {
        throw new AvaraException(
          'OCCUPANCY_RESTRICTED',
          'Akses fisik, kontrol perangkat, dan CCTV privat dibatasi bagi pemilik saat unit sedang disewakan (TENANT_OCCUPIED).',
          HttpStatus.FORBIDDEN,
        );
      }
    }
  }
}

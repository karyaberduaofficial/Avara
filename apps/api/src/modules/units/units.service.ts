import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditResult, OccupancyMode, UnitRelationshipType } from '@prisma/client';
import type {
  CreateUnitInput,
  InviteFamilyMemberInput,
  UpdateUnitInput,
} from '@avara/shared-types';
import { generateOpaqueToken, hashPassword } from '../../common/crypto/crypto.util';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class UnitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly audit: AuditService,
  ) {}

  private isBuildingAdmin(user: AuthenticatedUser): boolean {
    return user.roles.includes('SUPER_ADMIN') || user.roles.includes('BUILDING_MANAGER');
  }

  async getBuildingStructure() {
    const building = await this.prisma.building.findFirst({
      include: {
        floors: { orderBy: { floorNumber: 'asc' } },
        areas: {
          orderBy: { code: 'asc' },
          include: { floor: { select: { floorNumber: true, name: true } } },
        },
      },
    });
    if (!building) {
      throw new AvaraException('NOT_FOUND', 'Data gedung tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    return building;
  }

  async listUnits(user: AuthenticatedUser, filters: { occupancyMode?: OccupancyMode }) {
    const canViewAll =
      this.isBuildingAdmin(user) || user.roles.includes('RECEPTIONIST');

    const where = {
      deletedAt: null,
      ...(filters.occupancyMode ? { occupancyMode: filters.occupancyMode } : {}),
      ...(!canViewAll ? { id: { in: user.unitIds } } : {}),
    };

    const units = await this.prisma.unit.findMany({
      where,
      orderBy: { unitCode: 'asc' },
      include: {
        floor: { select: { id: true, floorNumber: true, name: true } },
        relationships: {
          where: { status: 'ACTIVE' },
          include: {
            user: { select: { id: true, fullName: true, email: true, accountStatus: true } },
          },
        },
        leases: {
          where: { status: 'ACTIVE' },
          include: {
            tenant: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
    });

    return units.map((u) => ({
      id: u.id,
      unitCode: u.unitCode,
      status: u.status,
      occupancyMode: u.occupancyMode,
      bedroomCount: u.bedroomCount,
      areaSqm: Number(u.areaSqm),
      floor: u.floor,
      activeMembersCount: u.relationships.length,
      activeMembers: u.relationships.map((r) => ({
        relationshipId: r.id,
        relationshipType: r.relationshipType,
        user: r.user,
      })),
      activeLease: u.leases[0]
        ? {
            id: u.leases[0].id,
            startsAt: u.leases[0].startsAt,
            endsAt: u.leases[0].endsAt,
            tenant: u.leases[0].tenant,
          }
        : null,
    }));
  }

  async createUnit(user: AuthenticatedUser, input: CreateUnitInput, meta: RequestMeta) {
    const floor = await this.prisma.floor.findUnique({
      where: { id: input.floorId },
      select: { id: true, buildingId: true },
    });
    if (!floor) {
      throw new AvaraException('NOT_FOUND', 'Lantai tujuan tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const existing = await this.prisma.unit.findUnique({
      where: {
        buildingId_unitCode: { buildingId: floor.buildingId, unitCode: input.unitCode },
      },
    });
    if (existing) {
      throw new AvaraException(
        'CONFLICT',
        `Kode unit ${input.unitCode} sudah terdaftar pada gedung ini.`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await this.prisma.unit.create({
      data: {
        buildingId: floor.buildingId,
        floorId: floor.id,
        unitCode: input.unitCode,
        bedroomCount: input.bedroomCount,
        areaSqm: input.areaSqm,
        occupancyMode: input.occupancyMode,
      },
      include: { floor: { select: { floorNumber: true, name: true } } },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'UNIT_CREATED',
      resourceType: 'UNIT',
      resourceId: created.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { unitCode: created.unitCode, occupancyMode: created.occupancyMode },
    });

    return { ...created, areaSqm: Number(created.areaSqm) };
  }

  async getUnitDetail(user: AuthenticatedUser, unitId: string) {
    await this.resourceScope.assertUnitAccess(user, unitId, 'READ_SUMMARY');

    const unit = await this.prisma.unit.findUnique({
      where: { id: unitId },
      include: {
        building: { select: { id: true, name: true, timezone: true } },
        floor: { select: { id: true, floorNumber: true, name: true } },
        relationships: {
          where: { status: 'ACTIVE' },
          include: {
            user: { select: { id: true, fullName: true, email: true, phone: true } },
          },
        },
        leases: {
          where: { status: 'ACTIVE' },
          include: {
            tenant: { select: { id: true, fullName: true, email: true } },
          },
        },
        accessGrants: {
          where: { status: 'ACTIVE' },
          include: {
            grantee: { select: { id: true, fullName: true, email: true } },
            issuer: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!unit || unit.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Unit tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    return {
      ...unit,
      areaSqm: Number(unit.areaSqm),
    };
  }

  async updateUnit(
    user: AuthenticatedUser,
    unitId: string,
    input: UpdateUnitInput,
    meta: RequestMeta,
  ) {
    const existing = await this.prisma.unit.findUnique({ where: { id: unitId } });
    if (!existing || existing.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Unit tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const updated = await this.prisma.unit.update({
      where: { id: unitId },
      data: {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.occupancyMode !== undefined ? { occupancyMode: input.occupancyMode } : {}),
        ...(input.bedroomCount !== undefined ? { bedroomCount: input.bedroomCount } : {}),
        ...(input.areaSqm !== undefined ? { areaSqm: input.areaSqm } : {}),
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'UNIT_UPDATED',
      resourceType: 'UNIT',
      resourceId: unitId,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        previousOccupancyMode: existing.occupancyMode,
        nextOccupancyMode: updated.occupancyMode,
        changes: input,
      },
    });

    return { ...updated, areaSqm: Number(updated.areaSqm) };
  }

  async getUnitMembers(user: AuthenticatedUser, unitId: string) {
    await this.resourceScope.assertUnitAccess(user, unitId, 'READ_SUMMARY');

    const [relationships, grants] = await Promise.all([
      this.prisma.unitRelationship.findMany({
        where: { unitId, status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true, accountStatus: true } },
        },
      }),
      this.prisma.accessGrant.findMany({
        where: { unitId, status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
        include: {
          grantee: { select: { id: true, fullName: true, email: true } },
          issuer: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    return { relationships, grants };
  }

  async getUnitHistory(user: AuthenticatedUser, unitId: string) {
    await this.resourceScope.assertUnitAccess(user, unitId, 'READ_SUMMARY');

    const [relationships, leases, grants] = await Promise.all([
      this.prisma.unitRelationship.findMany({
        where: { unitId },
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { id: true, fullName: true, email: true } } },
      }),
      this.prisma.lease.findMany({
        where: { unitId },
        orderBy: { createdAt: 'desc' },
        include: { tenant: { select: { id: true, fullName: true, email: true } } },
      }),
      this.prisma.accessGrant.findMany({
        where: { unitId },
        orderBy: { createdAt: 'desc' },
        include: {
          grantee: { select: { id: true, fullName: true, email: true } },
          issuer: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    return { relationships, leases, grants };
  }

  /**
   * FR-FAM-001, FR-FAM-002:
   * Only Building Staff, Active Tenant (on TENANT_OCCUPIED unit), or Unit Owner (on OWNER_OCCUPIED unit)
   * may invite a Family Member.
   * - FAMILY_MEMBER can NEVER escalate/invite others.
   * - UNIT_OWNER is blocked from adding family members while unit is TENANT_OCCUPIED.
   */
  async inviteFamilyMember(
    user: AuthenticatedUser,
    unitId: string,
    input: InviteFamilyMemberInput,
    meta: RequestMeta,
  ) {
    const unit = await this.prisma.unit.findUnique({
      where: { id: unitId },
      select: { id: true, buildingId: true, unitCode: true, occupancyMode: true, deletedAt: true },
    });
    if (!unit || unit.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Unit tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    if (!this.isBuildingAdmin(user)) {
      const myRels = await this.prisma.unitRelationship.findMany({
        where: { unitId, userId: user.id, status: 'ACTIVE' },
      });
      if (myRels.length === 0) {
        throw new AvaraException(
          'ACCESS_DENIED',
          'Anda tidak memiliki relasi aktif pada unit ini.',
          HttpStatus.FORBIDDEN,
        );
      }

      const isActiveTenant = myRels.some((r) => r.relationshipType === 'TENANT');
      const isActiveOwner = myRels.some((r) => r.relationshipType === 'UNIT_OWNER');
      const isFamilyOnly = !isActiveTenant && !isActiveOwner;

      if (isFamilyOnly) {
        throw new AvaraException(
          'ACCESS_DENIED',
          'Anggota keluarga tidak berwenang mengundang atau memperluas akses anggota lain.',
          HttpStatus.FORBIDDEN,
        );
      }

      if (isActiveOwner && !isActiveTenant && unit.occupancyMode === 'TENANT_OCCUPIED') {
        throw new AvaraException(
          'OCCUPANCY_RESTRICTED',
          'Pemilik tidak dapat menambahkan anggota keluarga ke unit yang sedang disewakan (TENANT_OCCUPIED).',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const email = input.email.trim().toLowerCase();
    const startsAt = input.startsAtUtc ? new Date(input.startsAtUtc) : new Date();
    const endsAt = input.endsAtUtc ? new Date(input.endsAtUtc) : null;

    const familyRole = await this.prisma.role.findUnique({
      where: { code: 'FAMILY_MEMBER' },
    });
    if (!familyRole) {
      throw new AvaraException('INTERNAL_ERROR', 'Konfigurasi role FAMILY_MEMBER belum siap.', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      let grantee = await tx.user.findUnique({ where: { email } });
      let accountCreated = false;
      if (!grantee) {
        // Generate secure non-guessable initial password hash; user resets password before first login
        const randomHash = await hashPassword(generateOpaqueToken(24));
        grantee = await tx.user.create({
          data: {
            email,
            fullName: input.fullName ?? email.split('@')[0] ?? 'Anggota Keluarga',
            phone: input.phone ?? null,
            passwordHash: randomHash,
            accountStatus: 'ACTIVE',
          },
        });
        await tx.userRole.create({
          data: {
            userId: grantee.id,
            roleId: familyRole.id,
            scopeType: 'BUILDING',
            scopeId: unit.buildingId,
          },
        });
        accountCreated = true;
      }

      const existingActive = await tx.unitRelationship.findFirst({
        where: {
          unitId,
          userId: grantee.id,
          relationshipType: UnitRelationshipType.FAMILY_MEMBER,
          status: 'ACTIVE',
        },
      });
      if (existingActive) {
        throw new AvaraException(
          'CONFLICT',
          'Pengguna ini sudah terdaftar sebagai anggota keluarga aktif pada unit tersebut.',
          HttpStatus.CONFLICT,
        );
      }

      const relationship = await tx.unitRelationship.create({
        data: {
          unitId,
          userId: grantee.id,
          relationshipType: UnitRelationshipType.FAMILY_MEMBER,
          status: 'ACTIVE',
          startsAt,
          endsAt,
        },
      });

      const grant = await tx.accessGrant.create({
        data: {
          unitId,
          grantedBy: user.id,
          granteeUserId: grantee.id,
          scope: input.scopes,
          startsAt,
          endsAt,
          status: 'ACTIVE',
        },
      });

      return {
        relationship,
        grant,
        accountCreated,
        grantee: { id: grantee.id, email: grantee.email, fullName: grantee.fullName },
      };
    });

    await this.audit.record({
      actorId: user.id,
      action: 'FAMILY_MEMBER_INVITED',
      resourceType: 'UNIT',
      resourceId: unitId,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        unitCode: unit.unitCode,
        granteeUserId: result.grantee.id,
        scopes: input.scopes,
        endsAt: endsAt?.toISOString() ?? null,
      },
    });

    return result;
  }

  /**
   * FR-FAM-003: Revoke a unit relationship & cascade revoke any associated AccessGrants.
   * FAMILY_MEMBER cannot revoke TENANT or UNIT_OWNER relationships.
   */
  async revokeRelationship(
    user: AuthenticatedUser,
    relationshipId: string,
    meta: RequestMeta,
  ) {
    const target = await this.prisma.unitRelationship.findUnique({
      where: { id: relationshipId },
      include: { unit: { select: { id: true, unitCode: true, occupancyMode: true } } },
    });
    if (!target) {
      throw new AvaraException('NOT_FOUND', 'Relasi unit tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    if (!this.isBuildingAdmin(user)) {
      if (target.relationshipType !== 'FAMILY_MEMBER') {
        throw new AvaraException(
          'ACCESS_DENIED',
          'Hanya pengelola gedung yang berwenang mencabut relasi Pemilik atau Penyewa utama.',
          HttpStatus.FORBIDDEN,
        );
      }

      const myRels = await this.prisma.unitRelationship.findMany({
        where: { unitId: target.unitId, userId: user.id, status: 'ACTIVE' },
      });
      const canRevokeFamily = myRels.some(
        (r) =>
          r.relationshipType === 'TENANT' ||
          (r.relationshipType === 'UNIT_OWNER' && target.unit.occupancyMode !== 'TENANT_OCCUPIED'),
      );
      if (!canRevokeFamily) {
        throw new AvaraException(
          'ACCESS_DENIED',
          'Anda tidak berwenang mencabut akses anggota pada unit ini.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.unitRelationship.update({
        where: { id: target.id },
        data: { status: 'REVOKED', endsAt: now },
      });
      await tx.accessGrant.updateMany({
        where: { unitId: target.unitId, granteeUserId: target.userId, status: 'ACTIVE' },
        data: { status: 'REVOKED', endsAt: now },
      });
    });

    await this.audit.record({
      actorId: user.id,
      action: 'UNIT_RELATIONSHIP_REVOKED',
      resourceType: 'UNIT_RELATIONSHIP',
      resourceId: target.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        unitId: target.unitId,
        unitCode: target.unit.unitCode,
        revokedUserId: target.userId,
        relationshipType: target.relationshipType,
      },
    });

    return { revoked: true, relationshipId: target.id };
  }
}

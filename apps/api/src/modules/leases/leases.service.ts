import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditResult, LeaseStatus, OccupancyMode, UnitRelationshipType } from '@prisma/client';
import type { CreateLeaseInput, TerminateLeaseInput } from '@avara/shared-types';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class LeasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listLeases(user: AuthenticatedUser, status?: LeaseStatus) {
    const canViewAll =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('RECEPTIONIST');

    return this.prisma.lease.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!canViewAll
          ? {
              OR: [{ tenantUserId: user.id }, { unitId: { in: user.unitIds } }],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        unit: { select: { id: true, unitCode: true, occupancyMode: true } },
        tenant: { select: { id: true, fullName: true, email: true } },
      },
    });
  }

  /**
   * FR-RES-005: Atomically activates a Lease, grants TENANT UnitRelationship,
   * and sets unit.occupancyMode = TENANT_OCCUPIED (restricting owner physical/CCTV access).
   */
  async createLease(user: AuthenticatedUser, input: CreateLeaseInput, meta: RequestMeta) {
    const [unit, tenant] = await Promise.all([
      this.prisma.unit.findUnique({ where: { id: input.unitId } }),
      this.prisma.user.findUnique({ where: { id: input.tenantUserId } }),
    ]);

    if (!unit || unit.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Unit tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (!tenant || tenant.accountStatus !== 'ACTIVE' || tenant.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Akun penyewa tidak ditemukan atau tidak aktif.', HttpStatus.NOT_FOUND);
    }

    const activeOverlap = await this.prisma.lease.findFirst({
      where: { unitId: input.unitId, status: 'ACTIVE' },
    });
    if (activeOverlap) {
      throw new AvaraException(
        'CONFLICT',
        'Unit ini masih memiliki kontrak sewa (lease) aktif. Akhiri lease sebelumnya terlebih dahulu.',
        HttpStatus.CONFLICT,
      );
    }

    const startsAt = new Date(input.startsAtUtc);
    const endsAt = new Date(input.endsAtUtc);

    const lease = await this.prisma.$transaction(async (tx) => {
      const created = await tx.lease.create({
        data: {
          unitId: unit.id,
          tenantUserId: tenant.id,
          startsAt,
          endsAt,
          status: 'ACTIVE',
          notes: input.notes ?? null,
        },
        include: {
          unit: { select: { id: true, unitCode: true } },
          tenant: { select: { id: true, fullName: true, email: true } },
        },
      });

      await tx.unitRelationship.create({
        data: {
          unitId: unit.id,
          userId: tenant.id,
          relationshipType: UnitRelationshipType.TENANT,
          status: 'ACTIVE',
          startsAt,
          endsAt,
        },
      });

      await tx.unit.update({
        where: { id: unit.id },
        data: { occupancyMode: OccupancyMode.TENANT_OCCUPIED },
      });

      return created;
    });

    await this.audit.record({
      actorId: user.id,
      action: 'LEASE_ACTIVATED',
      resourceType: 'LEASE',
      resourceId: lease.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        unitId: unit.id,
        unitCode: unit.unitCode,
        tenantUserId: tenant.id,
        nextOccupancyMode: OccupancyMode.TENANT_OCCUPIED,
      },
    });

    return lease;
  }

  /**
   * FR-RES-006: Atomically terminates a Lease AND cascades revocation to:
   * 1. Tenant's UnitRelationship
   * 2. All FAMILY_MEMBER UnitRelationships derived during the lease on that unit
   * 3. All active AccessGrants granted on that unit
   * 4. Recomputes unit.occupancyMode (OWNER_OCCUPIED if active owner exists, else VACANT)
   */
  async terminateLease(
    user: AuthenticatedUser,
    leaseId: string,
    input: TerminateLeaseInput,
    meta: RequestMeta,
  ) {
    const lease = await this.prisma.lease.findUnique({
      where: { id: leaseId },
      include: { unit: { select: { id: true, unitCode: true } } },
    });
    if (!lease) {
      throw new AvaraException('NOT_FOUND', 'Data lease tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (lease.status !== 'ACTIVE') {
      throw new AvaraException(
        'CONFLICT',
        `Lease sudah berstatus ${lease.status} dan tidak dapat diterminasi ulang.`,
        HttpStatus.CONFLICT,
      );
    }

    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      await tx.lease.update({
        where: { id: lease.id },
        data: {
          status: LeaseStatus.TERMINATED,
          endsAt: now,
          notes: lease.notes ? `${lease.notes} | Terminated: ${input.reason}` : `Terminated: ${input.reason}`,
        },
      });

      const revokedTenantRels = await tx.unitRelationship.updateMany({
        where: {
          unitId: lease.unitId,
          userId: lease.tenantUserId,
          relationshipType: UnitRelationshipType.TENANT,
          status: 'ACTIVE',
        },
        data: { status: 'REVOKED', endsAt: now },
      });

      // Cascade revoke derived family member relationships & active grants on this unit
      const revokedFamilyRels = await tx.unitRelationship.updateMany({
        where: {
          unitId: lease.unitId,
          relationshipType: UnitRelationshipType.FAMILY_MEMBER,
          status: 'ACTIVE',
        },
        data: { status: 'REVOKED', endsAt: now },
      });

      const revokedGrants = await tx.accessGrant.updateMany({
        where: { unitId: lease.unitId, status: 'ACTIVE' },
        data: { status: 'REVOKED', endsAt: now },
      });

      // Also cascade revoke active unit access credentials & unconsumed QR tokens (FR-RES-006)
      const affectedCreds = await tx.accessCredential.findMany({
        where: { unitId: lease.unitId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (affectedCreds.length > 0) {
        const credIds = affectedCreds.map((c) => c.id);
        await tx.accessCredential.updateMany({
          where: { id: { in: credIds } },
          data: { status: 'REVOKED', revokedAt: now, revokeReason: 'Lease terminated cascade' },
        });
        await tx.qrToken.updateMany({
          where: { credentialId: { in: credIds }, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      const activeOwner = await tx.unitRelationship.findFirst({
        where: {
          unitId: lease.unitId,
          relationshipType: UnitRelationshipType.UNIT_OWNER,
          status: 'ACTIVE',
        },
      });

      const nextOccupancyMode = activeOwner
        ? OccupancyMode.OWNER_OCCUPIED
        : OccupancyMode.VACANT;

      await tx.unit.update({
        where: { id: lease.unitId },
        data: { occupancyMode: nextOccupancyMode },
      });

      return {
        leaseId: lease.id,
        unitId: lease.unitId,
        unitCode: lease.unit.unitCode,
        revokedTenantRelationships: revokedTenantRels.count,
        revokedFamilyRelationships: revokedFamilyRels.count,
        revokedAccessGrants: revokedGrants.count,
        nextOccupancyMode,
      };
    });

    await this.audit.record({
      actorId: user.id,
      action: 'LEASE_TERMINATED_CASCADED',
      resourceType: 'LEASE',
      resourceId: lease.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { ...outcome, reason: input.reason },
    });

    return outcome;
  }

  /**
   * Sweep overdue active leases whose endsAt <= now (triggered by scheduler or admin action).
   */
  async expireOverdueLeases(user: AuthenticatedUser, meta: RequestMeta) {
    const now = new Date();
    const overdue = await this.prisma.lease.findMany({
      where: { status: 'ACTIVE', endsAt: { lte: now } },
    });

    const results = [];
    for (const lease of overdue) {
      const r = await this.terminateLease(
        user,
        lease.id,
        { reason: 'Masa sewa berakhir secara otomatis (Lease Expiry Sweep)' },
        meta,
      );
      results.push(r);
    }

    return { expiredCount: results.length, details: results };
  }
}

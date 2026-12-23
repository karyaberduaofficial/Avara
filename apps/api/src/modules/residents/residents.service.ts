import { HttpStatus, Injectable } from '@nestjs/common';
import { AccountStatus, AuditResult, CredentialStatus, Prisma } from '@prisma/client';
import type { UpdateProfileInput } from '@avara/shared-types';
import { verifyPassword } from '../../common/crypto/crypto.util';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class ResidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getProfile(user: AuthenticatedUser) {
    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        accountStatus: true,
        lastLoginAt: true,
        notificationPrefs: true,
        createdAt: true,
      },
    });
    if (!record) {
      throw new AvaraException('NOT_FOUND', 'Profil pengguna tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    return {
      ...record,
      roles: user.roles,
    };
  }

  async updateProfile(
    user: AuthenticatedUser,
    input: UpdateProfileInput,
    meta: { ipAddress?: string; requestId?: string },
  ) {
    const existing = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, notificationPrefs: true },
    });
    if (!existing) {
      throw new AvaraException('NOT_FOUND', 'Pengguna tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const mergedPrefs =
      input.notificationPrefs && typeof existing.notificationPrefs === 'object' && existing.notificationPrefs !== null
        ? { ...(existing.notificationPrefs as Record<string, unknown>), ...input.notificationPrefs }
        : input.notificationPrefs;

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(mergedPrefs !== undefined
          ? { notificationPrefs: mergedPrefs as Prisma.InputJsonValue }
          : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        notificationPrefs: true,
        updatedAt: true,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'RESIDENT_PROFILE_UPDATED',
      resourceType: 'USER',
      resourceId: user.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { updatedFields: Object.keys(input) },
    });

    return updated;
  }

  async listResidentUnits(user: AuthenticatedUser) {
    const now = new Date();
    const relationships = await this.prisma.unitRelationship.findMany({
      where: {
        userId: user.id,
        status: 'ACTIVE',
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      orderBy: { createdAt: 'asc' },
      include: {
        unit: {
          include: {
            building: { select: { id: true, name: true, timezone: true } },
            floor: { select: { id: true, floorNumber: true, name: true } },
          },
        },
      },
    });

    return relationships.map((rel) => ({
      relationshipId: rel.id,
      relationshipType: rel.relationshipType,
      startsAt: rel.startsAt,
      endsAt: rel.endsAt,
      unit: {
        id: rel.unit.id,
        unitCode: rel.unit.unitCode,
        status: rel.unit.status,
        occupancyMode: rel.unit.occupancyMode,
        bedroomCount: rel.unit.bedroomCount,
        areaSqm: Number(rel.unit.areaSqm),
        floor: rel.unit.floor,
        building: rel.unit.building,
      },
    }));
  }

  async listAllUsersForManagement(user: AuthenticatedUser) {
    const isManager =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('RECEPTIONIST');
    if (!isManager) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Hanya pengelola gedung yang berwenang melihat daftar akun penghuni.',
        HttpStatus.FORBIDDEN,
      );
    }

    const users = await this.prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { fullName: 'asc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        accountStatus: true,
        lastLoginAt: true,
        userRoles: { include: { role: { select: { code: true, name: true } } } },
        unitRelationships: {
          where: { status: 'ACTIVE' },
          include: { unit: { select: { id: true, unitCode: true } } },
        },
      },
    });

    return users.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      phone: u.phone,
      accountStatus: u.accountStatus,
      lastLoginAt: u.lastLoginAt,
      roles: u.userRoles.map((ur) => ur.role.code),
      activeUnits: u.unitRelationships.map((r) => ({
        unitId: r.unit.id,
        unitCode: r.unit.unitCode,
        relationshipType: r.relationshipType,
      })),
    }));
  }

  /**
   * App Store Guideline 5.1.1(v) & Google Play Data Deletion Compliance:
   * Allows resident/user to self-deactivate account after password confirmation,
   * immediately revoking all active sessions, access credentials, and dynamic QR tokens.
   */
  async deactivateOwnAccount(
    user: AuthenticatedUser,
    password: string,
    reason: string | undefined,
    meta: { ipAddress?: string; requestId?: string },
  ) {
    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, passwordHash: true, accountStatus: true },
    });
    if (!record) {
      throw new AvaraException('NOT_FOUND', 'Akun tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const ok = await verifyPassword(record.passwordHash, password);
    if (!ok) {
      throw new AvaraException(
        'UNAUTHORIZED',
        'Kata sandi konfirmasi tidak valid. Penonaktifan akun dibatalkan.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { accountStatus: AccountStatus.INACTIVE },
      });
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.accessCredential.updateMany({
        where: { userId: user.id, status: CredentialStatus.ACTIVE },
        data: { status: CredentialStatus.REVOKED, revokedAt: now, revokeReason: 'ACCOUNT_SELF_DEACTIVATED' },
      });
      await tx.qrToken.updateMany({
        where: { issuedByUserId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    await this.audit.record({
      actorId: user.id,
      action: 'ACCOUNT_SELF_DEACTIVATED',
      resourceType: 'USER',
      resourceId: user.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { reason: reason ?? 'Requested by user via AVARA Living' },
    });

    return { deactivated: true, accountStatus: AccountStatus.INACTIVE };
  }
}

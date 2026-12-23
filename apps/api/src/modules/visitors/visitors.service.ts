import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditResult, VisitorInvitationStatus, VisitorType } from '@prisma/client';
import type { CreateVisitorInvitationInput, ValidateVisitorInput } from '@avara/shared-types';
import { generateOpaqueToken, sha256Hex } from '../../common/crypto/crypto.util';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class VisitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isVisitorStaff(user: AuthenticatedUser): boolean {
    return (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('RECEPTIONIST') ||
      user.roles.includes('SECURITY')
    );
  }

  async listInvitations(user: AuthenticatedUser, status?: VisitorInvitationStatus) {
    const isStaff = this.isVisitorStaff(user);
    return this.prisma.visitorInvitation.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!isStaff
          ? { OR: [{ hostUserId: user.id }, { unitId: { in: user.unitIds } }] }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        unit: { select: { id: true, unitCode: true } },
        host: { select: { id: true, fullName: true } },
        events: {
          orderBy: { occurredAt: 'desc' },
          take: 10,
          include: {
            accessPoint: { select: { id: true, code: true, name: true } },
            verifiedBy: { select: { id: true, fullName: true } },
          },
        },
      },
    });
  }

  /**
   * FR-VIS-001..003, FR-VIS-007, FR-TMP-001..003:
   * Resident invites visitor with explicit time window, maxUses, and explicit allowedAccessPointIds.
   * Lobby access NEVER automatically grants private unit door access.
   */
  async createInvitation(
    user: AuthenticatedUser,
    input: CreateVisitorInvitationInput,
    meta: RequestMeta,
  ) {
    const building = await this.prisma.building.findFirst();
    if (!building) {
      throw new AvaraException('NOT_FOUND', 'Data properti belum tersedia.', HttpStatus.NOT_FOUND);
    }

    if (!this.isVisitorStaff(user)) {
      await this.resourceScope.assertUnitAccess(user, input.unitId, 'PHYSICAL_ACCESS');
    }

    // Verify all requested access points exist and do NOT belong to another unit
    const uniqueApIds = [...new Set(input.allowedAccessPointIds)];
    const accessPoints = await this.prisma.accessPoint.findMany({
      where: { id: { in: uniqueApIds } },
    });
    if (accessPoints.length !== uniqueApIds.length) {
      throw new AvaraException('NOT_FOUND', 'Salah satu titik akses tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    for (const ap of accessPoints) {
      if (ap.unitId && ap.unitId !== input.unitId) {
        throw new AvaraException(
          'ACCESS_DENIED',
          `Titik akses "${ap.name}" milik unit lain tidak boleh dimasukkan dalam undangan tamu.`,
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const rawToken = `avv_${generateOpaqueToken(24)}`;
    const tokenHash = sha256Hex(rawToken);
    const startsAt = new Date(input.startsAtUtc);
    const endsAt = new Date(input.endsAtUtc);

    const invitation = await this.prisma.$transaction(async (tx) => {
      const inv = await tx.visitorInvitation.create({
        data: {
          buildingId: building.id,
          unitId: input.unitId,
          hostUserId: user.id,
          visitorName: input.visitorName,
          visitorContact: input.visitorContact,
          visitorType: input.visitorType as VisitorType,
          allowedAccessPointIds: uniqueApIds,
          startsAt,
          endsAt,
          maxUses: input.maxUses,
          status: VisitorInvitationStatus.ACTIVE,
        },
        include: {
          unit: { select: { id: true, unitCode: true } },
          host: { select: { id: true, fullName: true } },
        },
      });

      await tx.visitorToken.create({
        data: {
          invitationId: inv.id,
          tokenHash,
          expiresAt: endsAt,
          maxUses: input.maxUses,
        },
      });

      return inv;
    });

    await this.audit.record({
      actorId: user.id,
      action: 'VISITOR_INVITATION_CREATED',
      resourceType: 'VISITOR_INVITATION',
      resourceId: invitation.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        unitCode: invitation.unit.unitCode,
        visitorType: invitation.visitorType,
        allowedAccessPointCodes: accessPoints.map((a) => a.code),
        maxUses: invitation.maxUses,
      },
    });

    return {
      invitation,
      visitorQrPayload: rawToken,
      allowedAccessPoints: accessPoints.map((a) => ({ id: a.id, code: a.code, name: a.name })),
    };
  }

  /**
   * FR-VIS-004: Immediate cancellation revokes visitor QR tokens immediately.
   */
  async cancelInvitation(user: AuthenticatedUser, invitationId: string, meta: RequestMeta) {
    const inv = await this.prisma.visitorInvitation.findUnique({ where: { id: invitationId } });
    if (!inv) {
      throw new AvaraException('NOT_FOUND', 'Undangan tamu tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    if (!this.isVisitorStaff(user) && inv.hostUserId !== user.id) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak berwenang membatalkan undangan tamu ini.',
        HttpStatus.FORBIDDEN,
      );
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.visitorToken.updateMany({
        where: { invitationId: inv.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.visitorEvent.create({
        data: {
          invitationId: inv.id,
          verifiedByUserId: user.id,
          eventType: 'CANCELLED',
          reasonCode: 'INVITATION_CANCELLED',
        },
      });
      return tx.visitorInvitation.update({
        where: { id: inv.id },
        data: { status: VisitorInvitationStatus.CANCELLED, cancelledAt: now },
      });
    });

    await this.audit.record({
      actorId: user.id,
      action: 'VISITOR_INVITATION_CANCELLED',
      resourceType: 'VISITOR_INVITATION',
      resourceId: inv.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return updated;
  }

  /**
   * FR-VIS-005, FR-VIS-008, FR-TMP-003:
   * Security scans Visitor QR at a specific AccessPoint.
   * Strictly verifies area whitelist (Lobby token MUST fail at Unit Door), active window, revocation,
   * and atomically consumes usage quota.
   */
  async validateVisitorQr(
    user: AuthenticatedUser,
    input: ValidateVisitorInput,
    meta: RequestMeta,
  ) {
    const tokenHash = sha256Hex(input.token);
    const tok = await this.prisma.visitorToken.findUnique({
      where: { tokenHash },
      include: {
        invitation: {
          include: {
            unit: { select: { id: true, unitCode: true } },
            host: { select: { id: true, fullName: true } },
          },
        },
      },
    });

    if (!tok) {
      throw new AvaraException('TOKEN_INVALID', 'QR tamu tidak dikenali.', HttpStatus.UNAUTHORIZED);
    }

    const inv = tok.invitation;
    const now = new Date();

    const recordDenial = async (reasonCode: string) => {
      await this.prisma.visitorEvent.create({
        data: {
          invitationId: inv.id,
          accessPointId: input.accessPointId,
          verifiedByUserId: user.id,
          eventType: 'VALIDATION_DENIED',
          reasonCode,
        },
      });
      await this.audit.record({
        actorId: user.id,
        action: 'VISITOR_QR_VALIDATION_DENIED',
        resourceType: 'VISITOR_INVITATION',
        resourceId: inv.id,
        result: AuditResult.DENIED,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        metadata: { accessPointId: input.accessPointId, reasonCode },
      });
    };

    if (tok.revokedAt || inv.status === VisitorInvitationStatus.CANCELLED || inv.status === VisitorInvitationStatus.REJECTED) {
      await recordDenial('TOKEN_REVOKED');
      throw new AvaraException('TOKEN_REVOKED', 'Undangan tamu sudah dibatalkan atau dicabut.', HttpStatus.UNAUTHORIZED);
    }

    if (now < inv.startsAt) {
      await recordDenial('OUTSIDE_SCHEDULE_EARLY');
      throw new AvaraException('OUTSIDE_SCHEDULE', 'Undangan tamu belum memasuki jadwal kunjungan.', HttpStatus.FORBIDDEN);
    }

    if (now >= inv.endsAt || now >= tok.expiresAt) {
      await recordDenial('TOKEN_EXPIRED');
      throw new AvaraException('TOKEN_EXPIRED', 'Undangan tamu sudah kedaluwarsa.', HttpStatus.UNAUTHORIZED);
    }

    // FR-TMP-003 & FR-VIS-008: Explicit area enforcement (Lobby entry NEVER opens Unit Door!)
    if (!inv.allowedAccessPointIds.includes(input.accessPointId)) {
      await recordDenial('AREA_NOT_PERMITTED');
      throw new AvaraException(
        'AREA_NOT_PERMITTED',
        'QR tamu tidak mencakup izin untuk titik akses/pintu ini (FR-TMP-003).',
        HttpStatus.FORBIDDEN,
      );
    }

    // Atomic quota consumption
    const consumed = await this.prisma.$queryRaw<Array<{ used_count: number; max_uses: number }>>`
      UPDATE visitor_tokens
      SET used_count = used_count + 1,
          consumed_at = CASE WHEN used_count + 1 >= max_uses THEN NOW() ELSE consumed_at END
      WHERE id = ${tok.id}::uuid
        AND revoked_at IS NULL
        AND expires_at > NOW()
        AND used_count < max_uses
      RETURNING used_count, max_uses
    `;

    const row = consumed[0];
    if (!row) {
      await recordDenial('TOKEN_ALREADY_USED');
      throw new AvaraException(
        'TOKEN_ALREADY_USED',
        'Batas jumlah pemakaian QR tamu telah habis.',
        HttpStatus.CONFLICT,
      );
    }

    const newUsedCount = row.used_count;
    const isExhausted = newUsedCount >= row.max_uses;

    await this.prisma.$transaction(async (tx) => {
      await tx.visitorInvitation.update({
        where: { id: inv.id },
        data: {
          usedCount: newUsedCount,
          ...(isExhausted ? { status: VisitorInvitationStatus.USED } : {}),
        },
      });
      await tx.visitorEvent.create({
        data: {
          invitationId: inv.id,
          accessPointId: input.accessPointId,
          verifiedByUserId: user.id,
          eventType: 'VALIDATION_GRANTED',
          reasonCode: 'VALID_VISITOR_QR',
        },
      });
    });

    await this.notifications.notifyUser({
      userId: inv.hostUserId,
      category: 'VISITOR',
      title: `Tamu ${inv.visitorName} Terverifikasi`,
      body: `QR tamu ${inv.visitorName} (${inv.visitorType}) untuk Unit ${inv.unit.unitCode} berhasil diverifikasi oleh ${user.fullName}.`,
      lockScreenSummary: 'Tamu undangan Anda telah diverifikasi di pos keamanan.',
      resourceType: 'VISITOR_INVITATION',
      resourceId: inv.id,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'VISITOR_QR_VALIDATED',
      resourceType: 'VISITOR_INVITATION',
      resourceId: inv.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        unitCode: inv.unit.unitCode,
        accessPointId: input.accessPointId,
        usedCount: newUsedCount,
        maxUses: inv.maxUses,
      },
    });

    return {
      decision: 'GRANTED',
      invitationId: inv.id,
      visitorName: inv.visitorName,
      visitorType: inv.visitorType,
      unitCode: inv.unit.unitCode,
      hostName: inv.host.fullName,
      usedCount: newUsedCount,
      maxUses: inv.maxUses,
    };
  }

  /**
   * FR-VIS-006: Security logs explicit check-in or check-out event.
   */
  async recordPresenceEvent(
    user: AuthenticatedUser,
    invitationId: string,
    eventType: 'CHECK_IN' | 'CHECK_OUT',
    meta: RequestMeta,
  ) {
    const inv = await this.prisma.visitorInvitation.findUnique({ where: { id: invitationId } });
    if (!inv) {
      throw new AvaraException('NOT_FOUND', 'Undangan tamu tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const ev = await this.prisma.visitorEvent.create({
      data: {
        invitationId: inv.id,
        verifiedByUserId: user.id,
        eventType,
        reasonCode: eventType === 'CHECK_IN' ? 'MANUAL_SECURITY_CHECK_IN' : 'MANUAL_SECURITY_CHECK_OUT',
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: `VISITOR_${eventType}`,
      resourceType: 'VISITOR_INVITATION',
      resourceId: inv.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return ev;
  }
}

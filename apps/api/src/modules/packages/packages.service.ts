import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditResult, PackageStatus } from '@prisma/client';
import type { CreatePackageInput, VerifyPackagePickupInput } from '@avara/shared-types';
import { generateOpaqueToken, sha256Hex } from '../../common/crypto/crypto.util';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

const PICKUP_TOKEN_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class PackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isPackageStaff(user: AuthenticatedUser): boolean {
    return (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('RECEPTIONIST')
    );
  }

  async listPackages(user: AuthenticatedUser, status?: PackageStatus) {
    const isStaff = this.isPackageStaff(user);
    return this.prisma.packageItem.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(!isStaff ? { unitId: { in: user.unitIds } } : {}),
      },
      orderBy: { receivedAt: 'desc' },
      include: {
        unit: { select: { id: true, unitCode: true, occupancyMode: true } },
        recipientUser: { select: { id: true, fullName: true } },
        receivedBy: { select: { id: true, fullName: true } },
        handedOverBy: { select: { id: true, fullName: true } },
        pickedUpBy: { select: { id: true, fullName: true } },
        events: { orderBy: { occurredAt: 'asc' } },
      },
    });
  }

  /**
   * FR-PKG-001..004: Log incoming package, optionally store photo in private MinIO bucket,
   * notify active unit occupants without leaking tracking/sender PII on lock screen.
   */
  async createPackage(user: AuthenticatedUser, input: CreatePackageInput, meta: RequestMeta) {
    const building = await this.prisma.building.findFirst();
    if (!building) {
      throw new AvaraException('NOT_FOUND', 'Data properti belum tersedia.', HttpStatus.NOT_FOUND);
    }

    const unit = await this.prisma.unit.findUnique({ where: { id: input.unitId } });
    if (!unit || unit.deletedAt !== null) {
      throw new AvaraException('NOT_FOUND', 'Unit tujuan paket tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    let photoBucket: string | null = null;
    let photoObjectPath: string | null = null;
    if (input.photoBase64 && input.photoMimeType) {
      const buckets = this.storage.getBuckets();
      const ext = input.photoMimeType.split('/')[1] ?? 'jpg';
      const uploaded = await this.storage.uploadBase64PrivateObject({
        bucket: buckets.packages,
        prefix: `unit-${unit.unitCode}`,
        fileName: `parcel.${ext}`,
        mimeType: input.photoMimeType,
        contentBase64: input.photoBase64,
      });
      photoBucket = uploaded.bucket;
      photoObjectPath = uploaded.objectPath;
    }

    const pkg = await this.prisma.$transaction(async (tx) => {
      const created = await tx.packageItem.create({
        data: {
          buildingId: building.id,
          unitId: unit.id,
          recipientUserId: input.recipientUserId ?? null,
          recipientName: input.recipientName,
          courier: input.courier,
          trackingNumber: input.trackingNumber ?? null,
          notes: input.notes ?? null,
          photoBucket,
          photoObjectPath,
          status: PackageStatus.NOTIFIED,
          receivedByUserId: user.id,
        },
        include: {
          unit: { select: { id: true, unitCode: true } },
          receivedBy: { select: { id: true, fullName: true } },
        },
      });

      await tx.packageEvent.createMany({
        data: [
          {
            packageId: created.id,
            actorUserId: user.id,
            eventType: 'RECEIVED',
            note: `Diterima dari ${input.courier}${input.trackingNumber ? ` (${input.trackingNumber})` : ''}.`,
          },
          {
            packageId: created.id,
            actorUserId: user.id,
            eventType: 'NOTIFIED',
            note: 'Notifikasi paket masuk dikirim ke penghuni unit.',
          },
        ],
      });

      return created;
    });

    await this.notifications.notifyUnitOccupants(unit.id, {
      category: 'PACKAGE',
      title: `Paket Masuk untuk Unit ${unit.unitCode}`,
      body: `Paket dari ${input.courier} untuk ${input.recipientName} telah tiba di Resepsionis AVARA Residence. Terbitkan QR Pickup saat hendak mengambil.`,
      lockScreenSummary: 'Anda memiliki paket baru di Resepsionis AVARA Residence.',
      resourceType: 'PACKAGE',
      resourceId: pkg.id,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'PACKAGE_RECEIVED',
      resourceType: 'PACKAGE',
      resourceId: pkg.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { unitCode: unit.unitCode, courier: input.courier, hasPhoto: Boolean(photoObjectPath) },
    });

    return pkg;
  }

  async getPackagePhotoSignedUrl(user: AuthenticatedUser, packageId: string) {
    const pkg = await this.prisma.packageItem.findUnique({ where: { id: packageId } });
    if (!pkg) {
      throw new AvaraException('NOT_FOUND', 'Data paket tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (!this.isPackageStaff(user)) {
      await this.resourceScope.assertUnitAccess(user, pkg.unitId, 'PHYSICAL_ACCESS');
    }
    if (!pkg.photoBucket || !pkg.photoObjectPath) {
      throw new AvaraException('NOT_FOUND', 'Paket ini tidak memiliki foto lampiran.', HttpStatus.NOT_FOUND);
    }
    const signed = await this.storage.createPresignedDownloadUrl(pkg.photoBucket, pkg.photoObjectPath);
    return { packageId: pkg.id, ...signed };
  }

  /**
   * FR-PKG-005 & FR-PKG-006: Issue opaque one-time QR pickup token scoped to authorized unit occupant.
   */
  async issuePickupToken(user: AuthenticatedUser, packageId: string, meta: RequestMeta) {
    const pkg = await this.prisma.packageItem.findUnique({
      where: { id: packageId },
      include: { unit: { select: { id: true, unitCode: true } } },
    });
    if (!pkg) {
      throw new AvaraException('NOT_FOUND', 'Data paket tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (pkg.status === PackageStatus.PICKED_UP || pkg.status === PackageStatus.RETURNED || pkg.status === PackageStatus.CANCELLED) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `QR pickup tidak dapat diterbitkan karena paket berstatus ${pkg.status}.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    // Only active resident occupant (respecting TENANT_OCCUPIED!) may issue pickup token
    await this.resourceScope.assertUnitAccess(user, pkg.unitId, 'PHYSICAL_ACCESS');

    const rawToken = `avp_${generateOpaqueToken(24)}`;
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + PICKUP_TOKEN_TTL_MS);

    await this.prisma.$transaction(async (tx) => {
      await tx.packagePickupToken.updateMany({
        where: { packageId: pkg.id, revokedAt: null, consumedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.packagePickupToken.create({
        data: {
          packageId: pkg.id,
          issuedForUserId: user.id,
          tokenHash,
          expiresAt,
          maxUses: 1,
        },
      });
      await tx.packageItem.update({
        where: { id: pkg.id },
        data: { status: PackageStatus.READY_FOR_PICKUP },
      });
      await tx.packageEvent.create({
        data: {
          packageId: pkg.id,
          actorUserId: user.id,
          eventType: 'PICKUP_TOKEN_ISSUED',
          note: 'Penghuni menerbitkan token QR one-time pickup.',
        },
      });
    });

    await this.audit.record({
      actorId: user.id,
      action: 'PACKAGE_PICKUP_TOKEN_ISSUED',
      resourceType: 'PACKAGE',
      resourceId: pkg.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { unitCode: pkg.unit.unitCode, expiresAtUtc: expiresAt.toISOString() },
    });

    return {
      packageId: pkg.id,
      pickupQrPayload: rawToken,
      expiresAtUtc: expiresAt.toISOString(),
      maxUses: 1,
    };
  }

  /**
   * Authorized reception/manager simulator helper:
   * Mints a real one-time avp_ pickup token for the unit's active occupant (respecting TENANT_OCCUPIED)
   * so staff can immediately verify & test QR pickup handover on the dashboard.
   */
  async issueSimulatorDemoPickupToken(user: AuthenticatedUser, packageId: string, meta: RequestMeta) {
    const pkg = await this.prisma.packageItem.findUnique({
      where: { id: packageId },
      include: {
        unit: {
          select: {
            id: true,
            unitCode: true,
            occupancyMode: true,
            relationships: {
              where: { status: 'ACTIVE' },
              include: { user: { select: { id: true, fullName: true } } },
            },
          },
        },
      },
    });
    if (!pkg) {
      throw new AvaraException('NOT_FOUND', 'Data paket tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (
      pkg.status === PackageStatus.PICKED_UP ||
      pkg.status === PackageStatus.RETURNED ||
      pkg.status === PackageStatus.CANCELLED
    ) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        `QR pickup tidak dapat diterbitkan karena paket berstatus ${pkg.status}.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const rels = pkg.unit.relationships;
    const preferredRel =
      pkg.unit.occupancyMode === 'TENANT_OCCUPIED'
        ? rels.find((r) => r.relationshipType === 'TENANT') ??
          rels.find((r) => r.relationshipType === 'FAMILY_MEMBER')
        : rels.find((r) => r.relationshipType === 'UNIT_OWNER') ?? rels[0];

    const issuedForUserId = preferredRel?.user.id ?? user.id;
    const issuedForName = preferredRel?.user.fullName ?? user.fullName;

    const rawToken = `avp_${generateOpaqueToken(24)}`;
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + PICKUP_TOKEN_TTL_MS);

    await this.prisma.$transaction(async (tx) => {
      await tx.packagePickupToken.updateMany({
        where: { packageId: pkg.id, revokedAt: null, consumedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.packagePickupToken.create({
        data: {
          packageId: pkg.id,
          issuedForUserId,
          tokenHash,
          expiresAt,
          maxUses: 1,
        },
      });
      await tx.packageItem.update({
        where: { id: pkg.id },
        data: { status: PackageStatus.READY_FOR_PICKUP },
      });
      await tx.packageEvent.create({
        data: {
          packageId: pkg.id,
          actorUserId: user.id,
          eventType: 'PICKUP_TOKEN_ISSUED',
          note: `Token QR pickup uji diterbitkan untuk ${issuedForName}.`,
        },
      });
    });

    await this.audit.record({
      actorId: user.id,
      action: 'PACKAGE_SIMULATOR_PICKUP_TOKEN_ISSUED',
      resourceType: 'PACKAGE',
      resourceId: pkg.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { unitCode: pkg.unit.unitCode, issuedForName, expiresAtUtc: expiresAt.toISOString() },
    });

    return {
      packageId: pkg.id,
      unitCode: pkg.unit.unitCode,
      issuedForName,
      pickupQrPayload: rawToken,
      expiresAtUtc: expiresAt.toISOString(),
      maxUses: 1,
    };
  }

  /**
   * FR-PKG-006: Verify one-time QR pickup token without consuming yet (Receptionist preview).
   */
  async verifyPickupToken(
    user: AuthenticatedUser,
    packageId: string,
    input: VerifyPackagePickupInput,
  ) {
    const tokenHash = sha256Hex(input.token);
    const tok = await this.prisma.packagePickupToken.findUnique({
      where: { tokenHash },
      include: {
        packageItem: { include: { unit: { select: { unitCode: true } } } },
        issuedFor: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!tok || tok.packageId !== packageId) {
      throw new AvaraException(
        'TOKEN_INVALID',
        'Token QR pickup tidak dikenali atau tidak sesuai dengan paket ini.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (tok.revokedAt) {
      throw new AvaraException('TOKEN_REVOKED', 'Token QR pickup sudah dicabut.', HttpStatus.UNAUTHORIZED);
    }
    if (tok.expiresAt <= new Date()) {
      throw new AvaraException('TOKEN_EXPIRED', 'Token QR pickup sudah kedaluwarsa.', HttpStatus.UNAUTHORIZED);
    }
    if (tok.usedCount >= tok.maxUses) {
      throw new AvaraException('TOKEN_ALREADY_USED', 'Token QR pickup sudah pernah digunakan.', HttpStatus.CONFLICT);
    }

    return {
      valid: true,
      packageId: tok.packageId,
      unitCode: tok.packageItem.unit.unitCode,
      recipientName: tok.packageItem.recipientName,
      courier: tok.packageItem.courier,
      issuedFor: tok.issuedFor,
      expiresAtUtc: tok.expiresAt.toISOString(),
      verifiedBy: user.fullName,
    };
  }

  /**
   * FR-PKG-007 & FR-PKG-008: Atomic one-time QR consume & handover confirmation.
   * Concurrent or replay calls are rejected with 409 TOKEN_ALREADY_USED.
   */
  async confirmPickup(
    user: AuthenticatedUser,
    packageId: string,
    input: VerifyPackagePickupInput,
    meta: RequestMeta,
  ) {
    const tokenHash = sha256Hex(input.token);
    const tok = await this.prisma.packagePickupToken.findUnique({
      where: { tokenHash },
      include: {
        packageItem: { include: { unit: { select: { unitCode: true } } } },
        issuedFor: { select: { id: true, fullName: true } },
      },
    });

    if (!tok || tok.packageId !== packageId) {
      throw new AvaraException(
        'TOKEN_INVALID',
        'Token QR pickup tidak valid untuk paket ini.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (tok.revokedAt) {
      throw new AvaraException('TOKEN_REVOKED', 'Token QR pickup sudah dicabut.', HttpStatus.UNAUTHORIZED);
    }
    if (tok.expiresAt <= new Date()) {
      throw new AvaraException('TOKEN_EXPIRED', 'Token QR pickup sudah kedaluwarsa.', HttpStatus.UNAUTHORIZED);
    }

    // Atomic one-time consume inside SQL
    const consumed = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE package_pickup_tokens
      SET used_count = used_count + 1, consumed_at = NOW()
      WHERE id = ${tok.id}::uuid
        AND revoked_at IS NULL
        AND expires_at > NOW()
        AND used_count < max_uses
      RETURNING id
    `;

    if (consumed.length === 0) {
      await this.audit.record({
        actorId: user.id,
        action: 'PACKAGE_PICKUP_REPLAY_BLOCKED',
        resourceType: 'PACKAGE',
        resourceId: packageId,
        result: AuditResult.DENIED,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        metadata: { tokenId: tok.id },
      });
      throw new AvaraException(
        'TOKEN_ALREADY_USED',
        'Token QR pickup sudah terpakai (one-time use).',
        HttpStatus.CONFLICT,
      );
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const p = await tx.packageItem.update({
        where: { id: packageId },
        data: {
          status: PackageStatus.PICKED_UP,
          handedOverById: user.id,
          pickedUpById: tok.issuedForUserId,
          pickedUpAt: now,
        },
        include: {
          unit: { select: { unitCode: true } },
          handedOverBy: { select: { id: true, fullName: true } },
          pickedUpBy: { select: { id: true, fullName: true } },
        },
      });
      await tx.packageEvent.create({
        data: {
          packageId,
          actorUserId: user.id,
          eventType: 'PICKED_UP',
          note: `Diserahkan oleh ${user.fullName} kepada ${tok.issuedFor.fullName} via verifikasi QR one-time.`,
        },
      });
      return p;
    });

    await this.notifications.notifyUser({
      userId: tok.issuedForUserId,
      category: 'PACKAGE',
      title: `Paket Unit ${tok.packageItem.unit.unitCode} Telah Diambil`,
      body: `Paket dari ${tok.packageItem.courier} telah diserahkan oleh petugas ${user.fullName}.`,
      lockScreenSummary: 'Pengambilan paket Anda di Resepsionis telah terkonfirmasi.',
      resourceType: 'PACKAGE',
      resourceId: packageId,
    });

    await this.audit.record({
      actorId: user.id,
      action: 'PACKAGE_PICKED_UP',
      resourceType: 'PACKAGE',
      resourceId: packageId,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        unitCode: tok.packageItem.unit.unitCode,
        pickedUpBy: tok.issuedFor.fullName,
        handedOverBy: user.fullName,
      },
    });

    return updated;
  }
}

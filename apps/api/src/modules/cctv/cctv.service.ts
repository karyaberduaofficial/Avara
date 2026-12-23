import crypto from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditResult,
  FootageRequestStatus,
  IntegrationMode,
  PrivacyZone,
} from '@prisma/client';
import type {
  CreateCameraInput,
  CreateFootageRequestInput,
  ReviewFootageRequestInput,
} from '@avara/shared-types';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProtectedDemoStreamAdapter } from './camera-stream.adapter';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class CctvService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resourceScope: ResourceScopeService,
    private readonly streamAdapter: ProtectedDemoStreamAdapter,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isConfigManager(user: AuthenticatedUser): boolean {
    return user.permissions.includes('cctv:config:manage');
  }

  private canViewCommon(user: AuthenticatedUser): boolean {
    return user.permissions.includes('cctv:view:common:scoped');
  }

  private generateRequestNumber(): string {
    const now = new Date();
    const ymd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    return `FTG-${ymd}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  }

  /**
   * FR-CCTV-001, FR-CCTV-002, FR-CCTV-006:
   * Registers camera into building registry. Strictly rejects PROHIBITED_PRIVATE zones.
   */
  async registerCamera(user: AuthenticatedUser, input: CreateCameraInput, meta: RequestMeta) {
    if (input.privacyZone === 'PROHIBITED_PRIVATE') {
      await this.audit.record({
        actorId: user.id,
        action: 'CCTV_PROHIBITED_ZONE_BLOCKED',
        resourceType: 'CAMERA',
        result: AuditResult.DENIED,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        metadata: { cameraName: input.cameraName, privacyZone: input.privacyZone },
      });
      throw new AvaraException(
        'PRIVACY_ZONE_PROHIBITED',
        'Kamera pada zona PROHIBITED_PRIVATE (kamar mandi/toilet/ruang ganti) dilarang didaftarkan (FR-CCTV-006).',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (input.privacyZone === 'PRIVATE_UNIT' && !input.ownerUnitId) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        'Kamera zona PRIVATE_UNIT wajib dikaitkan dengan ownerUnitId.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const device = await this.prisma.device.findUnique({ where: { id: input.deviceId } });
    if (!device) {
      throw new AvaraException('NOT_FOUND', 'Perangkat kamera tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const buckets = this.storage.getBuckets();
    const camera = await this.prisma.camera.create({
      data: {
        buildingId: device.buildingId,
        deviceId: device.id,
        areaId: input.areaId ?? device.areaId ?? null,
        ownerUnitId: input.ownerUnitId ?? device.unitId ?? null,
        cameraCode: `CAM-${device.deviceCode.replace(/^CAM-/, '')}`,
        cameraName: input.cameraName,
        privacyZone: input.privacyZone as PrivacyZone,
        integrationMode: IntegrationMode.DEMO_MEDIA,
        streamBucket: buckets.cctvDemo,
        streamSourceRef: input.streamSourceRef,
      },
      include: {
        area: { select: { id: true, code: true, name: true } },
        ownerUnit: { select: { id: true, unitCode: true } },
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'CCTV_CAMERA_REGISTERED',
      resourceType: 'CAMERA',
      resourceId: camera.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { cameraCode: camera.cameraCode, privacyZone: camera.privacyZone },
    });

    return camera;
  }

  /**
   * FR-CCTV-003, FR-CCTV-004, FR-CCTV-005:
   * Lists cameras strictly according to role, privacy zone, and unit occupancy scope.
   * Note: SUPER_ADMIN/BUILDING_MANAGER may see metadata in registry, but `canWatchStream` is FALSE
   * for PRIVATE_UNIT cameras (no automatic private CCTV access!).
   */
  async listCameras(user: AuthenticatedUser) {
    const isCfg = this.isConfigManager(user);
    const canCommon = this.canViewCommon(user);

    const all = await this.prisma.camera.findMany({
      where: { isActive: true },
      orderBy: [{ privacyZone: 'asc' }, { cameraCode: 'asc' }],
      include: {
        area: { select: { id: true, code: true, name: true } },
        ownerUnit: { select: { id: true, unitCode: true, occupancyMode: true } },
        device: { select: { id: true, deviceCode: true, lifecycleStatus: true } },
      },
    });

    const visible: Array<Record<string, unknown>> = [];

    for (const cam of all) {
      if (cam.privacyZone === PrivacyZone.PROHIBITED_PRIVATE) continue;

      if (cam.privacyZone === PrivacyZone.PRIVATE_UNIT) {
        let residentCanWatch = false;
        if (cam.ownerUnitId && user.permissions.includes('cctv:view:private:scoped')) {
          try {
            await this.resourceScope.assertUnitAccess(user, cam.ownerUnitId, 'PRIVATE_CCTV');
            residentCanWatch = true;
          } catch {
            residentCanWatch = false;
          }
        }

        if (residentCanWatch) {
          visible.push({ ...cam, canWatchStream: true, streamPolicyNote: 'Private Unit Camera (Scoped)' });
        } else if (isCfg) {
          visible.push({
            ...cam,
            canWatchStream: false,
            streamPolicyNote: 'Metadata registry saja — Akses stream privat diblokir demi privasi penghuni.',
          });
        }
        continue;
      }

      if (cam.privacyZone === PrivacyZone.COMMON_RESTRICTED) {
        if (canCommon || isCfg) {
          visible.push({
            ...cam,
            canWatchStream: canCommon,
            streamPolicyNote: canCommon
              ? 'Common Area Restricted (Otorisasi Keamanan / Pengelola)'
              : 'Metadata registry saja — Role Anda tidak memiliki cctv:view:common:scoped.',
          });
        }
        continue;
      }

      if (cam.privacyZone === PrivacyZone.COMMON_APPROVED_VIEW) {
        visible.push({
          ...cam,
          canWatchStream: true,
          streamPolicyNote: 'Common Area Approved View (Demo Mode)',
        });
      }
    }

    return visible;
  }

  /**
   * FR-CCTV-003..010, FR-CCTV-012:
   * Enforces Zero-Trust CCTV Stream Authorization, records append-only `cctv_access_logs` + `audit_logs`,
   * and issues short-lived Private MinIO presigned URL with mandatory DEMO FOOTAGE metadata.
   */
  async createStreamSession(user: AuthenticatedUser, cameraId: string, meta: RequestMeta) {
    const cam = await this.prisma.camera.findUnique({
      where: { id: cameraId },
      include: {
        ownerUnit: { select: { id: true, unitCode: true, occupancyMode: true } },
        area: { select: { id: true, code: true, name: true } },
      },
    });
    if (!cam || !cam.isActive) {
      throw new AvaraException('NOT_FOUND', 'Kamera CCTV tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const logAccess = async (result: AuditResult, reasonCode: string, expiresAt?: Date) => {
      await this.prisma.cctvAccessLog.create({
        data: {
          cameraId: cam.id,
          userId: user.id,
          action: result === AuditResult.SUCCESS ? 'SESSION_ISSUED' : 'SESSION_DENIED',
          result,
          reasonCode,
          ipAddress: meta.ipAddress ?? null,
          expiresAt: expiresAt ?? null,
        },
      });
      await this.audit.record({
        actorId: user.id,
        action: result === AuditResult.SUCCESS ? 'CCTV_STREAM_SESSION_ISSUED' : 'CCTV_STREAM_ACCESS_DENIED',
        resourceType: 'CAMERA',
        resourceId: cam.id,
        result,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        metadata: { cameraCode: cam.cameraCode, privacyZone: cam.privacyZone, reasonCode },
      });
    };

    if (cam.privacyZone === PrivacyZone.PROHIBITED_PRIVATE) {
      await logAccess(AuditResult.DENIED, 'PRIVACY_ZONE_PROHIBITED');
      throw new AvaraException(
        'PRIVACY_ZONE_PROHIBITED',
        'Feed pada zona PROHIBITED_PRIVATE dilarang keras diakses.',
        HttpStatus.FORBIDDEN,
      );
    }

    // Check explicit time-bound CameraPermission override if present
    const now = new Date();
    const explicitPerm = await this.prisma.cameraPermission.findFirst({
      where: {
        cameraId: cam.id,
        userId: user.id,
        revokedAt: null,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
    });

    if (cam.privacyZone === PrivacyZone.PRIVATE_UNIT) {
      if (!explicitPerm) {
        // SUPER_ADMIN, BUILDING_MANAGER, SECURITY, FAMILY_MEMBER lack cctv:view:private:scoped -> strictly blocked!
        if (!user.permissions.includes('cctv:view:private:scoped')) {
          await logAccess(AuditResult.DENIED, 'PRIVATE_CCTV_PERMISSION_REQUIRED');
          throw new AvaraException(
            'ACCESS_DENIED',
            'Akses CCTV privat unit tidak diberikan otomatis ke staf/admin maupun akun tanpa izin privat (FR-CCTV-004).',
            HttpStatus.FORBIDDEN,
          );
        }
        if (!cam.ownerUnitId) {
          await logAccess(AuditResult.DENIED, 'UNIT_SCOPE_MISSING');
          throw new AvaraException('ACCESS_DENIED', 'Scope unit kamera tidak valid.', HttpStatus.FORBIDDEN);
        }
        try {
          await this.resourceScope.assertUnitAccess(user, cam.ownerUnitId, 'PRIVATE_CCTV');
        } catch (err) {
          const reason = err instanceof AvaraException ? err.code : 'UNIT_SCOPE_DENIED';
          await logAccess(AuditResult.DENIED, reason);
          throw err;
        }
      }
    } else if (cam.privacyZone === PrivacyZone.COMMON_RESTRICTED) {
      if (!explicitPerm && !this.canViewCommon(user)) {
        await logAccess(AuditResult.DENIED, 'COMMON_CCTV_RESTRICTED');
        throw new AvaraException(
          'ACCESS_DENIED',
          'Penghuni tidak dapat menonton CCTV area umum terbatas secara bebas. Gunakan fitur Permintaan Rekaman (FR-CCTV-005 & FR-CCTV-011).',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const session = await this.streamAdapter.createProtectedSession({
      cameraCode: cam.cameraCode,
      integrationMode: cam.integrationMode,
      streamBucket: cam.streamBucket,
      streamSourceRef: cam.streamSourceRef,
      ttlSeconds: 120,
    });

    await logAccess(AuditResult.SUCCESS, 'AUTHORIZED_DEMO_SESSION', new Date(session.expiresAtUtc));

    return {
      cameraId: cam.id,
      cameraCode: cam.cameraCode,
      cameraName: cam.cameraName,
      privacyZone: cam.privacyZone,
      ...session,
    };
  }

  /**
   * FR-CCTV-010: Audit history of every CCTV stream session attempt (granted & denied).
   */
  async listAccessLogs(user: AuthenticatedUser) {
    const canAll = this.isConfigManager(user) || user.permissions.includes('audit:read:all');
    return this.prisma.cctvAccessLog.findMany({
      where: canAll ? {} : { userId: user.id },
      orderBy: { accessedAt: 'desc' },
      take: 100,
      include: {
        camera: { select: { id: true, cameraCode: true, cameraName: true, privacyZone: true } },
        user: { select: { id: true, fullName: true, email: true } },
      },
    });
  }

  /**
   * FR-CCTV-011: Resident submits formal footage request for common area cameras.
   */
  async createFootageRequest(
    user: AuthenticatedUser,
    input: CreateFootageRequestInput,
    meta: RequestMeta,
  ) {
    const cam = await this.prisma.camera.findUnique({ where: { id: input.cameraId } });
    if (!cam || !cam.isActive) {
      throw new AvaraException('NOT_FOUND', 'Kamera tujuan permintaan rekaman tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    if (cam.privacyZone === PrivacyZone.PROHIBITED_PRIVATE || cam.privacyZone === PrivacyZone.PRIVATE_UNIT) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Permintaan rekaman formal hanya berlaku untuk kamera area umum.',
        HttpStatus.FORBIDDEN,
      );
    }

    const reqRecord = await this.prisma.footageRequest.create({
      data: {
        requestNumber: this.generateRequestNumber(),
        buildingId: cam.buildingId,
        cameraId: cam.id,
        requesterUserId: user.id,
        incidentReference: input.incidentReference ?? null,
        rangeStartsAt: new Date(input.rangeStartsAtUtc),
        rangeEndsAt: new Date(input.rangeEndsAtUtc),
        reason: input.reason,
        status: FootageRequestStatus.SUBMITTED,
      },
      include: {
        camera: { select: { id: true, cameraCode: true, cameraName: true } },
        requester: { select: { id: true, fullName: true } },
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'CCTV_FOOTAGE_REQUEST_CREATED',
      resourceType: 'FOOTAGE_REQUEST',
      resourceId: reqRecord.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { requestNumber: reqRecord.requestNumber, cameraCode: cam.cameraCode },
    });

    return reqRecord;
  }

  async listFootageRequests(user: AuthenticatedUser) {
    const canReview = user.permissions.includes('cctv:footage:review');
    return this.prisma.footageRequest.findMany({
      where: canReview ? {} : { requesterUserId: user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        camera: { select: { id: true, cameraCode: true, cameraName: true, privacyZone: true } },
        requester: { select: { id: true, fullName: true, email: true } },
        reviewedBy: { select: { id: true, fullName: true } },
      },
    });
  }

  async listRequestableCommonCameras() {
    return this.prisma.camera.findMany({
      where: {
        isActive: true,
        privacyZone: { in: [PrivacyZone.COMMON_RESTRICTED, PrivacyZone.COMMON_APPROVED_VIEW] },
      },
      select: { id: true, cameraCode: true, cameraName: true, privacyZone: true },
      orderBy: { cameraCode: 'asc' },
    });
  }

  async reviewFootageRequest(
    user: AuthenticatedUser,
    requestId: string,
    input: ReviewFootageRequestInput,
    meta: RequestMeta,
  ) {
    const reqRecord = await this.prisma.footageRequest.findUnique({
      where: { id: requestId },
      include: { camera: true },
    });
    if (!reqRecord) {
      throw new AvaraException('NOT_FOUND', 'Permintaan rekaman tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const approved = input.decision === 'APPROVE';
    const nextStatus = approved ? FootageRequestStatus.FULFILLED : FootageRequestStatus.REJECTED;

    const updated = await this.prisma.footageRequest.update({
      where: { id: reqRecord.id },
      data: {
        status: nextStatus,
        reviewedByUserId: user.id,
        reviewNote: input.reviewNote,
        reviewedAt: new Date(),
        ...(approved
          ? {
              fulfilledBucket: reqRecord.camera.streamBucket,
              fulfilledObjectPath: reqRecord.camera.streamSourceRef,
            }
          : {}),
      },
      include: {
        camera: { select: { id: true, cameraCode: true, cameraName: true } },
        requester: { select: { id: true, fullName: true } },
        reviewedBy: { select: { id: true, fullName: true } },
      },
    });

    await this.notifications.notifyUser({
      userId: reqRecord.requesterUserId,
      category: 'ANNOUNCEMENT',
      title: `Permintaan Rekaman ${reqRecord.requestNumber}: ${nextStatus}`,
      body: approved
        ? `Permintaan rekaman kamera ${reqRecord.camera.cameraName} telah disetujui. Anda dapat mengakses klip bertanda DEMO FOOTAGE secara aman.`
        : `Permintaan rekaman ${reqRecord.requestNumber} ditolak. Catatan: ${input.reviewNote}`,
      lockScreenSummary: 'Pembaruan status permintaan rekaman CCTV AVARA Residence.',
      resourceType: 'FOOTAGE_REQUEST',
      resourceId: reqRecord.id,
    });

    await this.audit.record({
      actorId: user.id,
      action: approved ? 'CCTV_FOOTAGE_REQUEST_APPROVED' : 'CCTV_FOOTAGE_REQUEST_REJECTED',
      resourceType: 'FOOTAGE_REQUEST',
      resourceId: reqRecord.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { requestNumber: reqRecord.requestNumber, reviewNote: input.reviewNote },
    });

    return updated;
  }

  async getApprovedFootageDownloadUrl(
    user: AuthenticatedUser,
    requestId: string,
    meta: RequestMeta,
  ) {
    const reqRecord = await this.prisma.footageRequest.findUnique({ where: { id: requestId } });
    if (!reqRecord) {
      throw new AvaraException('NOT_FOUND', 'Permintaan rekaman tidak ditemukan.', HttpStatus.NOT_FOUND);
    }
    const canReview = user.permissions.includes('cctv:footage:review');
    if (!canReview && reqRecord.requesterUserId !== user.id) {
      throw new AvaraException('ACCESS_DENIED', 'Anda tidak berwenang mengunduh rekaman permintaan ini.', HttpStatus.FORBIDDEN);
    }
    if (
      (reqRecord.status !== FootageRequestStatus.APPROVED && reqRecord.status !== FootageRequestStatus.FULFILLED) ||
      !reqRecord.fulfilledBucket ||
      !reqRecord.fulfilledObjectPath
    ) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Rekaman belum disetujui atau belum tersedia.',
        HttpStatus.FORBIDDEN,
      );
    }

    const signed = await this.storage.createPresignedDownloadUrl(
      reqRecord.fulfilledBucket,
      reqRecord.fulfilledObjectPath,
      120,
    );

    await this.prisma.cctvAccessLog.create({
      data: {
        cameraId: reqRecord.cameraId,
        userId: user.id,
        action: 'FOOTAGE_DOWNLOADED',
        result: AuditResult.SUCCESS,
        reasonCode: `FOOTAGE_REQUEST_${reqRecord.requestNumber}`,
        ipAddress: meta.ipAddress ?? null,
        expiresAt: new Date(Date.now() + signed.expiresInSeconds * 1000),
      },
    });

    return {
      requestNumber: reqRecord.requestNumber,
      integrationMode: IntegrationMode.DEMO_MEDIA,
      isLiveStream: false,
      overlayLabel: 'DEMO FOOTAGE — BUKAN LIVE STREAM',
      ...signed,
    };
  }
}

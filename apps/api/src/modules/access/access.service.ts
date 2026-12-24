import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AccessDecision,
  AccessMethod,
  AuditResult,
  CredentialStatus,
  DoorCommandProgress,
} from '@prisma/client';
import type {
  CreateCredentialInput,
  EmergencyAccessInput,
  IssueQrInput,
  ProvisionNfcInput,
  ValidateQrInput,
} from '@avara/shared-types';
import { SimulatedNfcCredentialAdapter } from '../../adapters/nfc-access.adapter';
import { SimulatedSmartLockAdapter } from '../../adapters/simulated-smart-lock.adapter';
import { generateOpaqueToken, sha256Hex } from '../../common/crypto/crypto.util';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { ResourceScopeService } from '../../common/guards/resource-scope.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { getEnv } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import { RealtimeService } from '../realtime/realtime.service';

interface RequestMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class AccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly resourceScope: ResourceScopeService,
    private readonly smartLockAdapter: SimulatedSmartLockAdapter,
    private readonly nfcAdapter: SimulatedNfcCredentialAdapter,
    private readonly audit: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  private isStaffAll(user: AuthenticatedUser): boolean {
    return (
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('BUILDING_MANAGER') ||
      user.roles.includes('SECURITY')
    );
  }

  async listAccessPoints(user: AuthenticatedUser) {
    const staffAll = this.isStaffAll(user);
    const points = await this.prisma.accessPoint.findMany({
      where: staffAll
        ? { status: 'ACTIVE' }
        : {
            status: 'ACTIVE',
            OR: [{ unitId: null }, { unitId: { in: user.unitIds } }],
          },
      orderBy: { code: 'asc' },
      include: {
        unit: { select: { id: true, unitCode: true, occupancyMode: true } },
        area: { select: { id: true, code: true, name: true } },
        device: {
          select: {
            id: true,
            deviceCode: true,
            name: true,
            integrationMode: true,
            lifecycleStatus: true,
            hasDoorSensor: true,
            lastSeenAt: true,
          },
        },
      },
    });
    return points;
  }

  async listCredentials(user: AuthenticatedUser) {
    const canManage = user.permissions.includes('credentials:manage');
    return this.prisma.accessCredential.findMany({
      where: canManage ? {} : { userId: user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        unit: { select: { id: true, unitCode: true } },
        accessPoint: { select: { id: true, code: true, name: true } },
      },
    });
  }

  async createCredential(
    user: AuthenticatedUser,
    input: CreateCredentialInput,
    meta: RequestMeta,
  ) {
    const ref = `CRD-${input.method === 'DYNAMIC_QR' ? 'QR' : 'NFC'}-${generateOpaqueToken(10)}`;
    const cred = await this.prisma.accessCredential.create({
      data: {
        userId: input.userId,
        unitId: input.unitId ?? null,
        accessPointId: input.accessPointId ?? null,
        method: input.method as AccessMethod,
        credentialRef: ref,
        status: CredentialStatus.ACTIVE,
        startsAt: input.startsAtUtc ? new Date(input.startsAtUtc) : new Date(),
        endsAt: input.endsAtUtc ? new Date(input.endsAtUtc) : null,
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        unit: { select: { id: true, unitCode: true } },
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'ACCESS_CREDENTIAL_ISSUED',
      resourceType: 'ACCESS_CREDENTIAL',
      resourceId: cred.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { targetUserId: cred.userId, method: cred.method, unitId: cred.unitId },
    });

    return cred;
  }

  async provisionNfc(user: AuthenticatedUser, input: ProvisionNfcInput, meta: RequestMeta) {
    const provisioned = await this.nfcAdapter.provisionCredential({
      userId: input.userId,
      unitId: input.unitId,
      accessPointIds: input.accessPointId ? [input.accessPointId] : [],
      credentialMethod: input.method,
    });

    const cred = await this.prisma.accessCredential.create({
      data: {
        userId: input.userId,
        unitId: input.unitId,
        accessPointId: input.accessPointId ?? null,
        method: input.method as AccessMethod,
        credentialRef: provisioned.credentialRef,
        status: CredentialStatus.ACTIVE,
        endsAt: input.endsAtUtc ? new Date(input.endsAtUtc) : null,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'ACCESS_NFC_PROVISIONED',
      resourceType: 'ACCESS_CREDENTIAL',
      resourceId: cred.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        method: input.method,
        integrationMode: this.nfcAdapter.integrationMode,
        supportsIosHce: this.nfcAdapter.supportsIosHce,
      },
    });

    return {
      credential: cred,
      capabilities: {
        integrationMode: this.nfcAdapter.integrationMode,
        supportsDesfireCard: this.nfcAdapter.supportsDesfireCard,
        supportsAndroidHce: this.nfcAdapter.supportsAndroidHce,
        supportsIosHce: this.nfcAdapter.supportsIosHce,
        note: 'iOS Host Card Emulation dibatasi oleh Apple entitlement komersial; gunakan Dynamic QR atau kartu fisik MIFARE DESFire EV2/EV3.',
      },
    };
  }

  /**
   * FR-ACC-009: Instant revocation of credential + all active unexpired QR tokens under it.
   */
  async revokeCredential(
    user: AuthenticatedUser,
    credentialId: string,
    reason: string | undefined,
    meta: RequestMeta,
  ) {
    const cred = await this.prisma.accessCredential.findUnique({ where: { id: credentialId } });
    if (!cred) {
      throw new AvaraException('NOT_FOUND', 'Kredensial tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const canManage = user.permissions.includes('credentials:manage');
    if (!canManage && cred.userId !== user.id) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Anda tidak berwenang mencabut kredensial milik pengguna lain.',
        HttpStatus.FORBIDDEN,
      );
    }

    const now = new Date();
    const revokedTokens = await this.prisma.$transaction(async (tx) => {
      await tx.accessCredential.update({
        where: { id: cred.id },
        data: {
          status: CredentialStatus.REVOKED,
          revokedAt: now,
          revokedBy: user.id,
          revokeReason: reason ?? 'Revoked by authorized actor',
        },
      });
      const res = await tx.qrToken.updateMany({
        where: { credentialId: cred.id, revokedAt: null },
        data: { revokedAt: now },
      });
      return res.count;
    });

    if (cred.method === 'NFC_CARD' || cred.method === 'NFC_HCE') {
      await this.nfcAdapter.revokeCredential(cred.credentialRef);
    }

    await this.audit.record({
      actorId: user.id,
      action: 'ACCESS_CREDENTIAL_REVOKED',
      resourceType: 'ACCESS_CREDENTIAL',
      resourceId: cred.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: { targetUserId: cred.userId, revokedTokens, reason: reason ?? null },
    });

    return { revoked: true, credentialId: cred.id, revokedQrTokensCount: revokedTokens };
  }

  /**
   * FR-ACC-002..004, FR-ACC-016:
   * Issues a short-lived, opaque, PII-free Dynamic QR token (only SHA-256 hash saved in DB).
   */
  async issueDynamicQr(user: AuthenticatedUser, input: IssueQrInput, meta: RequestMeta) {
    const rl = await this.redis.checkRateLimit(`access:qr:issue:${user.id}`, 15, 60);
    if (!rl.allowed) {
      throw new AvaraException(
        'RATE_LIMITED',
        `Terlalu banyak permintaan QR. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const accessPoint = await this.prisma.accessPoint.findUnique({
      where: { id: input.accessPointId },
      include: {
        device: { select: { id: true, integrationMode: true, lifecycleStatus: true, hasDoorSensor: true } },
      },
    });

    if (!accessPoint || accessPoint.status !== 'ACTIVE') {
      throw new AvaraException('NOT_FOUND', 'Access point tidak ditemukan atau tidak aktif.', HttpStatus.NOT_FOUND);
    }

    // Strict unit & occupancy mode check (blocks other units Anti-IDOR and Owner on TENANT_OCCUPIED)
    if (accessPoint.unitId) {
      await this.resourceScope.assertUnitAccess(user, accessPoint.unitId, 'PHYSICAL_ACCESS');
    }

    const now = new Date();
    const credential = await this.prisma.accessCredential.findFirst({
      where: {
        userId: user.id,
        method: AccessMethod.DYNAMIC_QR,
        status: CredentialStatus.ACTIVE,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        AND: [
          {
            OR: [
              { accessPointId: accessPoint.id },
              ...(accessPoint.unitId ? [{ unitId: accessPoint.unitId, accessPointId: null }] : []),
              ...(accessPoint.unitId === null ? [{ accessPointId: null }] : []),
            ],
          },
        ],
      },
    });

    if (!credential) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Tidak ada kredensial Dynamic QR aktif untuk titik akses ini.',
        HttpStatus.FORBIDDEN,
      );
    }

    const env = getEnv();
    const ttlSeconds = env.QR_TOKEN_DEFAULT_TTL_SECONDS;
    const opaqueToken = `avq_${generateOpaqueToken(32)}`;
    const tokenHash = sha256Hex(opaqueToken);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await this.prisma.qrToken.create({
      data: {
        credentialId: credential.id,
        accessPointId: accessPoint.id,
        issuedByUserId: user.id,
        tokenHash,
        purpose: input.purpose,
        expiresAt,
        maxUses: 1,
        usedCount: 0,
      },
    });

    return {
      qrPayload: opaqueToken,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds,
      accessPointId: accessPoint.id,
      accessPointName: accessPoint.name,
      controllerDeviceId: accessPoint.device.id,
      hasDoorSensor: accessPoint.hasDoorSensor,
      integrationMode: accessPoint.device.integrationMode,
      lifecycleStatus: accessPoint.device.lifecycleStatus,
    };
  }

  /**
   * Authorized staff simulator helper (SIMULATED mode):
   * Mints a short-lived one-time opaque avq_ token backed by an existing ACTIVE DYNAMIC_QR credential
   * for the selected access point so staff can verify the QR Scanner Simulator without manual mobile switching.
   */
  async issueSimulatorDemoQr(user: AuthenticatedUser, input: IssueQrInput, meta: RequestMeta) {
    const accessPoint = await this.prisma.accessPoint.findUnique({
      where: { id: input.accessPointId },
      include: {
        device: { select: { id: true, integrationMode: true, lifecycleStatus: true, hasDoorSensor: true } },
      },
    });

    if (!accessPoint || accessPoint.status !== 'ACTIVE') {
      throw new AvaraException('NOT_FOUND', 'Access point tidak ditemukan atau tidak aktif.', HttpStatus.NOT_FOUND);
    }

    const now = new Date();
    const credential = await this.prisma.accessCredential.findFirst({
      where: {
        method: AccessMethod.DYNAMIC_QR,
        status: CredentialStatus.ACTIVE,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        AND: [
          {
            OR: [
              { accessPointId: accessPoint.id },
              ...(accessPoint.unitId ? [{ unitId: accessPoint.unitId, accessPointId: null }] : []),
              ...(accessPoint.unitId === null ? [{ accessPointId: null }] : []),
            ],
          },
        ],
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    if (!credential) {
      throw new AvaraException(
        'NOT_FOUND',
        'Belum ada kredensial Dynamic QR aktif yang terdaftar untuk titik pintu ini.',
        HttpStatus.NOT_FOUND,
      );
    }

    const env = getEnv();
    const ttlSeconds = env.QR_TOKEN_DEFAULT_TTL_SECONDS;
    const opaqueToken = `avq_${generateOpaqueToken(32)}`;
    const tokenHash = sha256Hex(opaqueToken);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await this.prisma.qrToken.create({
      data: {
        credentialId: credential.id,
        accessPointId: accessPoint.id,
        issuedByUserId: credential.userId,
        tokenHash,
        purpose: input.purpose,
        expiresAt,
        maxUses: 1,
        usedCount: 0,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'ACCESS_SIMULATOR_QR_ISSUED',
      resourceType: 'ACCESS_POINT',
      resourceId: accessPoint.id,
      result: AuditResult.SUCCESS,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        accessPointCode: accessPoint.code,
        credentialRef: credential.credentialRef,
        credentialOwner: credential.user.fullName,
      },
    });

    return {
      qrPayload: opaqueToken,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds,
      accessPointId: accessPoint.id,
      accessPointCode: accessPoint.code,
      accessPointName: accessPoint.name,
      controllerDeviceId: accessPoint.device.id,
      credentialRef: credential.credentialRef,
      credentialOwnerName: credential.user.fullName,
      hasDoorSensor: accessPoint.hasDoorSensor,
      integrationMode: accessPoint.device.integrationMode,
      lifecycleStatus: accessPoint.device.lifecycleStatus,
    };
  }

  /**
   * FR-ACC-005..007, FR-ACC-010, FR-ACC-013:
   * Validates Dynamic QR token using an ATOMIC SQL conditional UPDATE to prevent race conditions.
   */
  async validateQr(input: ValidateQrInput, meta: RequestMeta) {
    const ip = meta.ipAddress ?? 'unknown';
    const rl = await this.redis.checkRateLimit(`access:qr:validate:${input.controllerDeviceId}:${ip}`, 40, 60);
    if (!rl.allowed) {
      throw new AvaraException('RATE_LIMITED', 'Terlalu banyak percobaan validasi QR.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const accessPoint = await this.prisma.accessPoint.findUnique({
      where: { id: input.accessPointId },
      include: { device: true },
    });
    if (!accessPoint || accessPoint.deviceId !== input.controllerDeviceId) {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Controller atau titik akses tidak terdaftar secara valid.',
        HttpStatus.FORBIDDEN,
      );
    }

    const recordDenied = async (
      reasonCode: string,
      status: HttpStatus,
      errorCode: 'TOKEN_EXPIRED' | 'TOKEN_REVOKED' | 'TOKEN_ALREADY_USED' | 'ACCESS_DENIED' | 'OCCUPANCY_RESTRICTED' | 'DEVICE_OFFLINE',
      message: string,
      extra?: { userId?: string | null; actorName?: string | null; credentialId?: string | null },
    ): Promise<never> => {
      const ev = await this.prisma.accessEvent.create({
        data: {
          userId: extra?.userId ?? null,
          credentialId: extra?.credentialId ?? null,
          accessPointId: accessPoint.id,
          controllerDeviceId: input.controllerDeviceId,
          method: AccessMethod.DYNAMIC_QR,
          decision: AccessDecision.DENIED,
          progress: DoorCommandProgress.FAILED,
          hasDoorSensor: accessPoint.hasDoorSensor,
          reasonCode,
        },
      });
      this.realtime.emitAccessEvent({
        id: ev.id,
        accessPointId: accessPoint.id,
        accessPointName: accessPoint.name,
        unitId: accessPoint.unitId,
        userId: extra?.userId ?? null,
        actorName: extra?.actorName ?? null,
        method: ev.method,
        decision: ev.decision,
        progress: ev.progress,
        hasDoorSensor: ev.hasDoorSensor,
        reasonCode: ev.reasonCode,
        integrationMode: accessPoint.device.integrationMode,
        occurredAt: ev.occurredAt.toISOString(),
      });
      throw new AvaraException(errorCode, message, status);
    };

    const tokenHash = sha256Hex(input.token);
    const qr = await this.prisma.qrToken.findUnique({
      where: { tokenHash },
      include: {
        credential: {
          include: {
            user: {
              include: {
                userRoles: { include: { role: true } },
                unitRelationships: { where: { status: 'ACTIVE' }, select: { unitId: true } },
              },
            },
          },
        },
      },
    });

    if (!qr) {
      return recordDenied('TOKEN_UNKNOWN', HttpStatus.UNAUTHORIZED, 'ACCESS_DENIED', 'Token QR tidak dikenali.');
    }

    const actor = qr.credential.user;
    const baseExtra = { userId: actor.id, actorName: actor.fullName, credentialId: qr.credentialId };

    if (qr.accessPointId !== accessPoint.id) {
      return recordDenied(
        'WRONG_ACCESS_POINT',
        HttpStatus.FORBIDDEN,
        'ACCESS_DENIED',
        'Token QR tidak berlaku untuk pintu/titik akses ini.',
        baseExtra,
      );
    }

    const now = new Date();
    if (qr.revokedAt !== null || qr.credential.status === CredentialStatus.REVOKED) {
      return recordDenied(
        'TOKEN_OR_CREDENTIAL_REVOKED',
        HttpStatus.UNAUTHORIZED,
        'TOKEN_REVOKED',
        'Token QR atau kredensial telah dicabut.',
        baseExtra,
      );
    }

    if (qr.credential.status !== CredentialStatus.ACTIVE) {
      return recordDenied(
        'CREDENTIAL_NOT_ACTIVE',
        HttpStatus.FORBIDDEN,
        'ACCESS_DENIED',
        'Status kredensial tidak aktif.',
        baseExtra,
      );
    }

    if (qr.expiresAt <= now || (qr.credential.endsAt && qr.credential.endsAt <= now)) {
      return recordDenied(
        'TOKEN_EXPIRED',
        HttpStatus.UNAUTHORIZED,
        'TOKEN_EXPIRED',
        'Token QR telah kedaluwarsa. Silakan buat QR baru.',
        baseExtra,
      );
    }

    if (actor.accountStatus !== 'ACTIVE' || actor.deletedAt !== null) {
      return recordDenied(
        'USER_INACTIVE',
        HttpStatus.FORBIDDEN,
        'ACCESS_DENIED',
        'Akun pemilik kredensial tidak aktif.',
        baseExtra,
      );
    }

    // Re-verify unit relationship & occupancy mode live at scan time!
    if (accessPoint.unitId) {
      try {
        await this.resourceScope.assertUnitAccess(
          {
            id: actor.id,
            email: actor.email,
            fullName: actor.fullName,
            sessionId: 'qr-validate',
            roles: actor.userRoles.map((ur) => ur.role.code),
            permissions: [],
            unitIds: actor.unitRelationships.map((r) => r.unitId),
          },
          accessPoint.unitId,
          'PHYSICAL_ACCESS',
        );
      } catch (err) {
        const code = err instanceof AvaraException ? err.code : 'ACCESS_DENIED';
        return recordDenied(
          code,
          HttpStatus.FORBIDDEN,
          code === 'OCCUPANCY_RESTRICTED' ? 'OCCUPANCY_RESTRICTED' : 'ACCESS_DENIED',
          err instanceof Error ? err.message : 'Akses unit ditolak.',
          baseExtra,
        );
      }
    }

    // ATOMIC ONE-TIME CONSUMPTION (prevents concurrent double-entry race condition!)
    const consumedRows = await this.prisma.$queryRaw<Array<{ id: string; used_count: number }>>`
      UPDATE qr_tokens
      SET used_count = used_count + 1, consumed_at = NOW()
      WHERE id = ${qr.id}::uuid
        AND used_count < max_uses
        AND revoked_at IS NULL
        AND expires_at > NOW()
      RETURNING id, used_count
    `;

    if (consumedRows.length !== 1) {
      return recordDenied(
        'TOKEN_ALREADY_USED',
        HttpStatus.CONFLICT,
        'TOKEN_ALREADY_USED',
        'Token QR sekali pakai ini sudah digunakan sebelumnya.',
        baseExtra,
      );
    }

    // Dispatch unlock via hardware-agnostic SmartLockAdapter
    const commandId = `cmd_${generateOpaqueToken(8)}`;
    const lockRes = await this.smartLockAdapter.sendUnlockCommand({
      deviceId: accessPoint.deviceId,
      accessPointId: accessPoint.id,
      commandId,
    });

    const isSuccess = lockRes.progress !== 'FAILED' && lockRes.progress !== 'TIMEOUT';
    const event = await this.prisma.accessEvent.create({
      data: {
        userId: actor.id,
        credentialId: qr.credentialId,
        accessPointId: accessPoint.id,
        controllerDeviceId: accessPoint.deviceId,
        method: AccessMethod.DYNAMIC_QR,
        decision: isSuccess ? AccessDecision.GRANTED : AccessDecision.DENIED,
        progress: lockRes.progress as DoorCommandProgress,
        hasDoorSensor: lockRes.hasDoorSensor,
        reasonCode: isSuccess ? 'VALID_DYNAMIC_QR' : 'DEVICE_OFFLINE',
        deviceEventId: commandId,
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: isSuccess ? 'ACCESS_DOOR_GRANTED' : 'ACCESS_DOOR_DEVICE_FAILED',
      resourceType: 'ACCESS_POINT',
      resourceId: accessPoint.id,
      result: isSuccess ? AuditResult.SUCCESS : AuditResult.FAILURE,
      ipAddress: ip,
      requestId: meta.requestId,
      metadata: {
        accessPointCode: accessPoint.code,
        progress: lockRes.progress,
        hasDoorSensor: lockRes.hasDoorSensor,
        integrationMode: this.smartLockAdapter.integrationMode,
      },
    });

    this.realtime.emitAccessEvent({
      id: event.id,
      accessPointId: accessPoint.id,
      accessPointName: accessPoint.name,
      unitId: accessPoint.unitId,
      userId: actor.id,
      actorName: actor.fullName,
      method: event.method,
      decision: event.decision,
      progress: event.progress,
      hasDoorSensor: event.hasDoorSensor,
      reasonCode: event.reasonCode,
      integrationMode: this.smartLockAdapter.integrationMode,
      occurredAt: event.occurredAt.toISOString(),
    });

    if (!isSuccess) {
      throw new AvaraException(
        'DEVICE_OFFLINE',
        'Akses disetujui, namun perangkat kunci sedang OFFLINE atau gagal merespons.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    return {
      eventId: event.id,
      decision: event.decision,
      progress: event.progress,
      hasDoorSensor: event.hasDoorSensor,
      integrationMode: this.smartLockAdapter.integrationMode,
      honestMessage: lockRes.hasDoorSensor
        ? 'Perintah buka kunci diterima dan sensor pintu mengonfirmasi pintu terbuka.'
        : 'Perintah buka kunci diterima perangkat (sensor pintu tidak tersedia — sistem tidak mengklaim pintu fisik pasti terbuka).',
      steps: [
        { key: 'ACCESS_GRANTED', label: 'Akses Disetujui', completed: true },
        { key: 'UNLOCK_COMMAND_SENT', label: 'Perintah Terkirim ke Gateway', completed: true },
        { key: 'DEVICE_ACKNOWLEDGED', label: 'Diterima Perangkat Kunci', completed: true },
        {
          key: 'DOOR_OPEN_CONFIRMED',
          label: lockRes.hasDoorSensor
            ? 'Pintu Terkonfirmasi Terbuka'
            : 'Sensor Pintu Tidak Tersedia',
          completed: lockRes.progress === 'DOOR_OPEN_CONFIRMED',
        },
      ],
      occurredAt: event.occurredAt.toISOString(),
    };
  }

  /**
   * FR-ACC-014 & FR-EMG-006: Audited Emergency Access Override.
   */
  async executeEmergencyAccess(
    user: AuthenticatedUser,
    input: EmergencyAccessInput,
    meta: RequestMeta,
  ) {
    const accessPoint = await this.prisma.accessPoint.findUnique({
      where: { id: input.accessPointId },
      include: { device: true },
    });
    if (!accessPoint) {
      throw new AvaraException('NOT_FOUND', 'Access point tidak ditemukan.', HttpStatus.NOT_FOUND);
    }

    const commandId = `emg_${generateOpaqueToken(8)}`;
    const lockRes = await this.smartLockAdapter.sendUnlockCommand({
      deviceId: accessPoint.deviceId,
      accessPointId: accessPoint.id,
      commandId,
      durationSeconds: input.durationSeconds,
    });

    const isSuccess = lockRes.progress !== 'FAILED' && lockRes.progress !== 'TIMEOUT';

    const [emgRecord, accessEvent] = await this.prisma.$transaction(async (tx) => {
      const emg = await tx.emergencyAccessEvent.create({
        data: {
          actorUserId: user.id,
          accessPointId: accessPoint.id,
          reason: input.reason,
          durationSeconds: input.durationSeconds,
          progress: lockRes.progress as DoorCommandProgress,
          result: isSuccess ? AuditResult.SUCCESS : AuditResult.FAILURE,
        },
      });
      const ev = await tx.accessEvent.create({
        data: {
          userId: user.id,
          accessPointId: accessPoint.id,
          controllerDeviceId: accessPoint.deviceId,
          method: AccessMethod.EMERGENCY_OVERRIDE,
          decision: isSuccess ? AccessDecision.GRANTED : AccessDecision.DENIED,
          progress: lockRes.progress as DoorCommandProgress,
          hasDoorSensor: lockRes.hasDoorSensor,
          reasonCode: 'EMERGENCY_ACCESS_OVERRIDE',
          deviceEventId: commandId,
        },
      });
      return [emg, ev];
    });

    await this.audit.record({
      actorId: user.id,
      action: 'EMERGENCY_ACCESS_EXECUTED',
      resourceType: 'ACCESS_POINT',
      resourceId: accessPoint.id,
      result: isSuccess ? AuditResult.SUCCESS : AuditResult.FAILURE,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      metadata: {
        accessPointCode: accessPoint.code,
        reason: input.reason,
        durationSeconds: input.durationSeconds,
        progress: lockRes.progress,
        emergencyEventId: emgRecord.id,
      },
    });

    this.realtime.emitAccessEvent({
      id: accessEvent.id,
      accessPointId: accessPoint.id,
      accessPointName: accessPoint.name,
      unitId: accessPoint.unitId,
      userId: user.id,
      actorName: user.fullName,
      method: accessEvent.method,
      decision: accessEvent.decision,
      progress: accessEvent.progress,
      hasDoorSensor: accessEvent.hasDoorSensor,
      reasonCode: accessEvent.reasonCode,
      integrationMode: this.smartLockAdapter.integrationMode,
      occurredAt: accessEvent.occurredAt.toISOString(),
    });

    return {
      emergencyEventId: emgRecord.id,
      accessPointCode: accessPoint.code,
      progress: lockRes.progress,
      hasDoorSensor: lockRes.hasDoorSensor,
      integrationMode: this.smartLockAdapter.integrationMode,
      occurredAt: emgRecord.occurredAt.toISOString(),
    };
  }

  async listAccessEvents(user: AuthenticatedUser, limit = 30) {
    const staffAll = this.isStaffAll(user);
    const take = Math.min(100, Math.max(1, limit));

    const events = await this.prisma.accessEvent.findMany({
      where: staffAll
        ? {}
        : {
            OR: [
              { userId: user.id },
              { accessPoint: { unitId: { in: user.unitIds } } },
            ],
          },
      orderBy: { occurredAt: 'desc' },
      take,
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        accessPoint: {
          select: {
            id: true,
            code: true,
            name: true,
            unitId: true,
            device: { select: { integrationMode: true } },
          },
        },
      },
    });

    return events.map((e) => ({
      id: e.id,
      accessPointId: e.accessPointId,
      accessPointCode: e.accessPoint.code,
      accessPointName: e.accessPoint.name,
      unitId: e.accessPoint.unitId,
      userId: e.userId,
      actorName: e.user?.fullName ?? null,
      method: e.method,
      decision: e.decision,
      progress: e.progress,
      hasDoorSensor: e.hasDoorSensor,
      reasonCode: e.reasonCode,
      integrationMode: e.accessPoint.device.integrationMode,
      occurredAt: e.occurredAt.toISOString(),
    }));
  }
}

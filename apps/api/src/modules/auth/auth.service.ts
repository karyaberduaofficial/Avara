import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuditResult } from '@prisma/client';
import type { PermissionKey, RoleCode } from '@avara/shared-types';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../../common/crypto/crypto.util';
import {
  buildOtpAuthUri,
  generateTotpBase32Seed,
  verifyTotpCode,
} from '../../common/crypto/totp.util';
import type { AuthenticatedUser } from '../../common/decorators/auth.decorators';
import { AvaraException } from '../../common/exceptions/avara.exception';
import type { AccessTokenPayload } from '../../common/guards/jwt-auth.guard';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { getEnv } from '../../config/env';
import { AuditService } from '../audit/audit.service';

export interface RequestContextMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService,
  ) {}

  async login(emailRaw: string, password: string, ctx: RequestContextMeta) {
    const email = emailRaw.trim().toLowerCase();
    const ip = ctx.ipAddress ?? 'unknown';

    // FR-AUTH-005: Rate limit by IP + target email (5 attempts per 60s)
    const rl = await this.redis.checkRateLimit(`auth:login:${ip}:${email}`, 5, 60);
    if (!rl.allowed) {
      await this.audit.record({
        action: 'AUTH_LOGIN_RATE_LIMITED',
        resourceType: 'AUTH',
        result: AuditResult.DENIED,
        ipAddress: ip,
        requestId: ctx.requestId,
        metadata: { email, retryAfterSeconds: rl.retryAfterSeconds },
      });
      throw new AvaraException(
        'RATE_LIMITED',
        `Terlalu banyak percobaan login. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        userRoles: {
          include: {
            role: {
              include: { rolePermissions: { include: { permission: true } } },
            },
          },
        },
        unitRelationships: {
          where: { status: 'ACTIVE' },
          include: { unit: { select: { id: true, unitCode: true, occupancyMode: true } } },
        },
      },
    });

    if (!user || user.deletedAt !== null) {
      await this.audit.record({
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'AUTH',
        result: AuditResult.FAILURE,
        ipAddress: ip,
        requestId: ctx.requestId,
        metadata: { email, reason: 'INVALID_CREDENTIALS' },
      });
      throw new AvaraException(
        'UNAUTHORIZED',
        'Email atau kata sandi tidak valid.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (user.accountStatus !== 'ACTIVE') {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_LOGIN_BLOCKED_INACTIVE',
        resourceType: 'USER',
        resourceId: user.id,
        result: AuditResult.DENIED,
        ipAddress: ip,
        requestId: ctx.requestId,
        metadata: { accountStatus: user.accountStatus },
      });
      throw new AvaraException(
        'ACCOUNT_INACTIVE',
        'Akun tidak aktif atau ditangguhkan. Silakan hubungi pengelola gedung.',
        HttpStatus.FORBIDDEN,
      );
    }

    const valid = await verifyPassword(user.passwordHash, password);
    if (!valid) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'USER',
        resourceId: user.id,
        result: AuditResult.FAILURE,
        ipAddress: ip,
        requestId: ctx.requestId,
        metadata: { reason: 'WRONG_PASSWORD' },
      });
      throw new AvaraException(
        'UNAUTHORIZED',
        'Email atau kata sandi tidak valid.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    await this.redis.resetRateLimit(`auth:login:${ip}:${email}`);

    const env = getEnv();
    const refreshToken = generateOpaqueToken(48);
    const refreshTokenHash = sha256Hex(refreshToken);
    const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 86_400_000);

    const [session] = await this.prisma.$transaction([
      this.prisma.session.create({
        data: {
          userId: user.id,
          refreshTokenHash,
          ipAddress: ip,
          userAgent: ctx.userAgent ?? null,
          expiresAt,
        },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    const payload: AccessTokenPayload = {
      sub: user.id,
      sid: session.id,
      email: user.email,
    };
    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: env.JWT_ACCESS_TTL_SECONDS,
    });

    const roles = [...new Set(user.userRoles.map((ur) => ur.role.code as RoleCode))];
    const permissions = [
      ...new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.key as PermissionKey),
        ),
      ),
    ];

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'SESSION',
      resourceId: session.id,
      result: AuditResult.SUCCESS,
      ipAddress: ip,
      requestId: ctx.requestId,
      metadata: { roles },
    });

    return {
      accessToken,
      refreshToken,
      expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        roles,
        permissions,
        units: user.unitRelationships.map((r) => ({
          unitId: r.unit.id,
          unitCode: r.unit.unitCode,
          relationshipType: r.relationshipType,
          occupancyMode: r.unit.occupancyMode,
        })),
      },
    };
  }

  /**
   * Env-gated Demo Mode Quick Login (DEMO_MODE_ENABLED=true only).
   * Issues a genuine scoped session & RBAC token for a seeded demo role without exposing passwords to clients.
   */
  async demoLogin(
    roleCode:
      | 'SUPER_ADMIN'
      | 'BUILDING_MANAGER'
      | 'RECEPTIONIST'
      | 'SECURITY'
      | 'TECHNICIAN'
      | 'UNIT_OWNER'
      | 'TENANT'
      | 'FAMILY_MEMBER',
    ctx: RequestContextMeta,
  ) {
    const env = getEnv();
    if (env.DEMO_MODE_ENABLED !== 'true') {
      throw new AvaraException(
        'ACCESS_DENIED',
        'Mode demo tidak diaktifkan pada lingkungan ini.',
        HttpStatus.FORBIDDEN,
      );
    }

    const demoEmailMap: Record<typeof roleCode, string> = {
      SUPER_ADMIN: 'superadmin@avara-demo.id',
      BUILDING_MANAGER: 'manager@avara-demo.id',
      RECEPTIONIST: 'reception@avara-demo.id',
      SECURITY: 'security@avara-demo.id',
      TECHNICIAN: 'technician@avara-demo.id',
      UNIT_OWNER: 'owner.12a@avara-demo.id',
      TENANT: 'tenant.12a@avara-demo.id',
      FAMILY_MEMBER: 'family.12a@avara-demo.id',
    };

    const email = demoEmailMap[roleCode];
    const ip = ctx.ipAddress ?? 'unknown';

    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
          },
        },
        unitRelationships: {
          where: { status: 'ACTIVE' },
          include: { unit: { select: { id: true, unitCode: true, occupancyMode: true } } },
        },
      },
    });

    if (!user || user.deletedAt || user.accountStatus !== 'ACTIVE') {
      throw new AvaraException(
        'NOT_FOUND',
        `Akun demo untuk role ${roleCode} belum tersedia atau nonaktif.`,
        HttpStatus.NOT_FOUND,
      );
    }

    const refreshToken = generateOpaqueToken(48);
    const refreshTokenHash = sha256Hex(refreshToken);
    const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 86_400_000);

    const [session] = await this.prisma.$transaction([
      this.prisma.session.create({
        data: {
          userId: user.id,
          refreshTokenHash,
          ipAddress: ip,
          userAgent: ctx.userAgent ?? null,
          expiresAt,
        },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    const payload: AccessTokenPayload = {
      sub: user.id,
      sid: session.id,
      email: user.email,
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      expiresIn: env.JWT_ACCESS_TTL_SECONDS,
    });

    const roles = user.userRoles.map((ur) => ur.role.code);
    const permissions = [
      ...new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.key),
        ),
      ),
    ];

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_DEMO_LOGIN_SUCCESS',
      resourceType: 'SESSION',
      resourceId: session.id,
      result: AuditResult.SUCCESS,
      ipAddress: ip,
      requestId: ctx.requestId,
      metadata: { roles, mode: 'DEMO_QUICK_LOGIN' },
    });

    return {
      accessToken,
      refreshToken,
      expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        roles,
        permissions,
        units: user.unitRelationships.map((r) => ({
          unitId: r.unit.id,
          unitCode: r.unit.unitCode,
          relationshipType: r.relationshipType,
          occupancyMode: r.unit.occupancyMode,
        })),
      },
    };
  }

  async refresh(refreshTokenRaw: string, ctx: RequestContextMeta) {
    const ip = ctx.ipAddress ?? 'unknown';
    const rl = await this.redis.checkRateLimit(`auth:refresh:${ip}`, 20, 60);
    if (!rl.allowed) {
      throw new AvaraException(
        'RATE_LIMITED',
        'Terlalu banyak permintaan refresh sesi.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const tokenHash = sha256Hex(refreshTokenRaw);
    const existing = await this.prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new AvaraException('UNAUTHORIZED', 'Refresh token tidak valid.', HttpStatus.UNAUTHORIZED);
    }

    // Replay detection: reusing an already revoked/rotated refresh token revokes ALL user sessions!
    if (existing.revokedAt !== null) {
      await this.prisma.session.updateMany({
        where: { userId: existing.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record({
        actorId: existing.userId,
        action: 'AUTH_REFRESH_REPLAY_DETECTED',
        resourceType: 'SESSION',
        resourceId: existing.id,
        result: AuditResult.DENIED,
        ipAddress: ip,
        requestId: ctx.requestId,
        metadata: { actionTaken: 'ALL_SESSIONS_REVOKED' },
      });
      throw new AvaraException(
        'TOKEN_REVOKED',
        'Aktivitas sesi mencurigakan terdeteksi. Semua sesi telah dicabut, silakan login ulang.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (existing.expiresAt <= new Date() || existing.user.accountStatus !== 'ACTIVE') {
      throw new AvaraException(
        'TOKEN_EXPIRED',
        'Sesi telah kedaluwarsa atau akun tidak aktif.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const env = getEnv();
    const nextRefreshToken = generateOpaqueToken(48);
    const nextHash = sha256Hex(nextRefreshToken);
    const nextExpiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 86_400_000);

    const rotatedSession = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.session.create({
          data: {
            userId: existing.userId,
            refreshTokenHash: nextHash,
            ipAddress: ip,
            userAgent: ctx.userAgent ?? existing.userAgent,
            expiresAt: nextExpiresAt,
          },
        });
        await tx.session.update({
          where: { id: existing.id },
          data: { revokedAt: new Date(), replacedById: created.id },
        });
        return created;
      },
      { maxWait: 10_000, timeout: 15_000 },
    );

    const accessToken = await this.jwtService.signAsync(
      {
        sub: existing.user.id,
        sid: rotatedSession.id,
        email: existing.user.email,
      } satisfies AccessTokenPayload,
      { expiresIn: env.JWT_ACCESS_TTL_SECONDS },
    );

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      expiresInSeconds: env.JWT_ACCESS_TTL_SECONDS,
    };
  }

  async logout(user: AuthenticatedUser, ctx: RequestContextMeta): Promise<{ loggedOut: true }> {
    await this.prisma.session.updateMany({
      where: { id: user.sessionId, userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_LOGOUT',
      resourceType: 'SESSION',
      resourceId: user.sessionId,
      result: AuditResult.SUCCESS,
      ipAddress: ctx.ipAddress,
      requestId: ctx.requestId,
    });

    return { loggedOut: true };
  }

  async forgotPassword(emailRaw: string, ctx: RequestContextMeta) {
    const email = emailRaw.trim().toLowerCase();
    const ip = ctx.ipAddress ?? 'unknown';
    const rl = await this.redis.checkRateLimit(`auth:forgot:${ip}:${email}`, 3, 300);
    if (!rl.allowed) {
      throw new AvaraException(
        'RATE_LIMITED',
        'Terlalu banyak permintaan reset kata sandi. Silakan tunggu beberapa menit.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && user.accountStatus === 'ACTIVE' && user.deletedAt === null) {
      const resetToken = generateOpaqueToken(32);
      const tokenHash = sha256Hex(resetToken);
      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + 15 * 60_000),
        },
      });
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        resourceType: 'USER',
        resourceId: user.id,
        result: AuditResult.SUCCESS,
        ipAddress: ip,
        requestId: ctx.requestId,
      });
    }

    // Never enumerate whether an email exists
    return {
      message: 'Jika email terdaftar dan aktif, instruksi reset kata sandi telah diproses.',
    };
  }

  async resetPassword(tokenRaw: string, newPassword: string, ctx: RequestContextMeta) {
    const tokenHash = sha256Hex(tokenRaw);
    const now = new Date();
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt !== null || record.expiresAt <= now) {
      throw new AvaraException(
        'TOKEN_EXPIRED',
        'Token reset kata sandi tidak valid atau telah kedaluwarsa.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const nextHash = await hashPassword(newPassword);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: now },
      });
      if (updated.count !== 1) {
        throw new AvaraException(
          'TOKEN_ALREADY_USED',
          'Token reset kata sandi sudah pernah digunakan.',
          HttpStatus.CONFLICT,
        );
      }
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash: nextHash },
      });
      // Revoke all existing sessions on password change
      await tx.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    await this.audit.record({
      actorId: record.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      resourceType: 'USER',
      resourceId: record.userId,
      result: AuditResult.SUCCESS,
      ipAddress: ctx.ipAddress,
      requestId: ctx.requestId,
    });

    return { reset: true };
  }

  async getMe(user: AuthenticatedUser) {
    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        accountStatus: true,
        mfaEnabled: true,
        lastLoginAt: true,
        notificationPrefs: true,
        unitRelationships: {
          where: { status: 'ACTIVE' },
          include: {
            unit: {
              select: {
                id: true,
                unitCode: true,
                occupancyMode: true,
                status: true,
                floor: { select: { floorNumber: true, name: true } },
              },
            },
          },
        },
      },
    });

    return {
      ...record,
      roles: user.roles,
      permissions: user.permissions,
    };
  }

  /**
   * FR-AUTH-006: TOTP MFA Setup, Activation, Step-Up Verification, and Disablement.
   */
  async setupMfa(user: AuthenticatedUser, ctx: RequestContextMeta) {
    const seed = generateTotpBase32Seed(20);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaTotpSeed: seed, mfaEnabled: false },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_SETUP_INITIATED',
      resourceType: 'USER',
      resourceId: user.id,
      result: AuditResult.SUCCESS,
      ipAddress: ctx.ipAddress,
      requestId: ctx.requestId,
    });

    return {
      mfaEnabled: false,
      base32Seed: seed,
      otpAuthUri: buildOtpAuthUri(user.email, seed),
    };
  }

  async enableMfa(user: AuthenticatedUser, code: string, ctx: RequestContextMeta) {
    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, mfaTotpSeed: true },
    });
    if (!record?.mfaTotpSeed) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        'Inisiasi setup MFA terlebih dahulu melalui /auth/mfa/setup.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!verifyTotpCode(record.mfaTotpSeed, code)) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_ENABLE_FAILED',
        resourceType: 'USER',
        resourceId: user.id,
        result: AuditResult.FAILURE,
        ipAddress: ctx.ipAddress,
        requestId: ctx.requestId,
      });
      throw new AvaraException('UNAUTHORIZED', 'Kode TOTP 6 digit tidak valid.', HttpStatus.UNAUTHORIZED);
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabled: true },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_ENABLED',
      resourceType: 'USER',
      resourceId: user.id,
      result: AuditResult.SUCCESS,
      ipAddress: ctx.ipAddress,
      requestId: ctx.requestId,
    });

    return { mfaEnabled: true };
  }

  async verifyMfaCode(user: AuthenticatedUser, code: string, ctx: RequestContextMeta) {
    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, mfaEnabled: true, mfaTotpSeed: true },
    });
    if (!record?.mfaEnabled || !record.mfaTotpSeed) {
      throw new AvaraException('VALIDATION_ERROR', 'MFA belum diaktifkan pada akun ini.', HttpStatus.BAD_REQUEST);
    }

    const ok = verifyTotpCode(record.mfaTotpSeed, code);
    await this.audit.record({
      actorId: user.id,
      action: ok ? 'AUTH_MFA_VERIFIED' : 'AUTH_MFA_FAILED',
      resourceType: 'USER',
      resourceId: user.id,
      result: ok ? AuditResult.SUCCESS : AuditResult.FAILURE,
      ipAddress: ctx.ipAddress,
      requestId: ctx.requestId,
    });

    if (!ok) {
      throw new AvaraException('UNAUTHORIZED', 'Kode MFA TOTP tidak valid.', HttpStatus.UNAUTHORIZED);
    }

    return { verified: true, verifiedAtUtc: new Date().toISOString() };
  }

  async disableMfa(user: AuthenticatedUser, code: string, ctx: RequestContextMeta) {
    await this.verifyMfaCode(user, code, ctx);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabled: false, mfaTotpSeed: null },
    });
    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_DISABLED',
      resourceType: 'USER',
      resourceId: user.id,
      result: AuditResult.SUCCESS,
      ipAddress: ctx.ipAddress,
      requestId: ctx.requestId,
    });
    return { mfaEnabled: false };
  }
}

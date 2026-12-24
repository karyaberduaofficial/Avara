import { describe, expect, it, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { hashPassword, verifyPassword } from '../../common/crypto/crypto.util';
import { AvaraException } from '../../common/exceptions/avara.exception';
import { AuthService } from './auth.service';

describe('AuthService Security & Lifecycle (FR-AUTH-001..008)', () => {
  it('hashes passwords with Argon2id and rejects wrong password (FR-AUTH-008)', async () => {
    const hash = await hashPassword('UnitTestPass#2026!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'UnitTestPass#2026!')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPassword!')).toBe(false);
  }, 15_000);

  it('blocks login when Redis rate limit is exceeded (FR-AUTH-005)', async () => {
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const svc = new AuthService(
      {} as never,
      { checkRateLimit: vi.fn().mockResolvedValue({ allowed: false, remaining: 0, retryAfterSeconds: 42 }) } as never,
      {} as never,
      { record: auditRecord } as never,
    );

    await expect(svc.login('manager@avara-demo.id', 'any', { ipAddress: '127.0.0.1' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_LOGIN_RATE_LIMITED' }),
    );
  });

  it('rejects INACTIVE accounts even before accepting session (FR-AUTH-003)', async () => {
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const prismaMock = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'u-inactive',
          email: 'inactive@avara-demo.id',
          accountStatus: 'INACTIVE',
          deletedAt: null,
          passwordHash: 'unused',
          userRoles: [],
          unitRelationships: [],
        }),
      },
    };
    const svc = new AuthService(
      prismaMock as never,
      { checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, remaining: 4, retryAfterSeconds: 0 }) } as never,
      {} as never,
      { record: auditRecord } as never,
    );

    try {
      await svc.login('inactive@avara-demo.id', 'anything123', { ipAddress: '127.0.0.1' });
      expect.unreachable('Should have rejected inactive account');
    } catch (err) {
      expect(err).toBeInstanceOf(AvaraException);
      expect((err as AvaraException).code).toBe('ACCOUNT_INACTIVE');
      expect((err as AvaraException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    }
  });

  it('revokes ALL sessions on refresh token replay detection (FR-AUTH-002)', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 3 });
    const auditRecord = vi.fn().mockResolvedValue(undefined);
    const prismaMock = {
      session: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'sid-old',
          userId: 'user-1',
          revokedAt: new Date('2026-12-23T00:00:00Z'),
          expiresAt: new Date('2026-12-30T00:00:00Z'),
          user: { id: 'user-1', email: 'tenant@avara-demo.id', accountStatus: 'ACTIVE' },
        }),
        updateMany,
      },
    };

    const svc = new AuthService(
      prismaMock as never,
      { checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, remaining: 19, retryAfterSeconds: 0 }) } as never,
      {} as never,
      { record: auditRecord } as never,
    );

    await expect(svc.refresh('replayed-token-1234567890', { ipAddress: '127.0.0.1' })).rejects.toMatchObject({
      code: 'TOKEN_REVOKED',
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1', revokedAt: null } }),
    );
    expect(auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_REFRESH_REPLAY_DETECTED' }),
    );
  });
});

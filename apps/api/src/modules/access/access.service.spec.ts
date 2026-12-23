import { describe, expect, it, vi } from 'vitest';
import { SimulatedNfcCredentialAdapter } from '../../adapters/nfc-access.adapter';
import { SimulatedSmartLockAdapter } from '../../adapters/simulated-smart-lock.adapter';
import { AccessService } from './access.service';

describe('Smart Door Access Security & Honest State (FR-ACC-001..016)', () => {
  it('SimulatedSmartLockAdapter stops honestly at DEVICE_ACKNOWLEDGED when hasDoorSensor is false', async () => {
    const prismaMock = {
      device: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'dev-12a',
          lifecycleStatus: 'ONLINE',
          hasDoorSensor: false,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    };
    const adapter = new SimulatedSmartLockAdapter(prismaMock as never);
    const res = await adapter.sendUnlockCommand({
      deviceId: 'dev-12a',
      accessPointId: 'ap-12a',
      commandId: 'cmd-1',
    });

    expect(res.progress).toBe('DEVICE_ACKNOWLEDGED');
    expect(res.hasDoorSensor).toBe(false);
  });

  it('SimulatedSmartLockAdapter returns FAILED when smart lock is OFFLINE', async () => {
    const prismaMock = {
      device: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'dev-off',
          lifecycleStatus: 'OFFLINE',
          hasDoorSensor: true,
        }),
      },
    };
    const adapter = new SimulatedSmartLockAdapter(prismaMock as never);
    const res = await adapter.sendUnlockCommand({
      deviceId: 'dev-off',
      accessPointId: 'ap-off',
      commandId: 'cmd-2',
    });

    expect(res.progress).toBe('FAILED');
  });

  it('NfcCredentialAdapter honestly reports supportsIosHce=false and generates non-UID reference', async () => {
    const nfc = new SimulatedNfcCredentialAdapter();
    expect(nfc.supportsIosHce).toBe(false);
    expect(nfc.supportsDesfireCard).toBe(true);
    const res = await nfc.provisionCredential({
      userId: 'u1',
      unitId: 'unit1',
      accessPointIds: [],
      credentialMethod: 'NFC_CARD',
    });
    expect(res.credentialRef.startsWith('NFC-DESFIRE-')).toBe(true);
  });

  it('validateQr rejects replayed one-time QR atomically when SQL update returns 0 rows', async () => {
    const emitAccessEvent = vi.fn();
    const prismaMock = {
      accessPoint: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'ap-12a',
          code: 'AP-UNIT-12A',
          name: 'Pintu Unit 12A',
          unitId: null,
          deviceId: 'dev-12a',
          hasDoorSensor: false,
          device: { integrationMode: 'SIMULATED' },
        }),
      },
      qrToken: {
        findUnique: vi.fn().mockResolvedValue({
          id: '11111111-1111-4111-8111-111111111111',
          credentialId: 'cred-1',
          accessPointId: 'ap-12a',
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          credential: {
            status: 'ACTIVE',
            endsAt: null,
            user: {
              id: 'user-1',
              email: 'tenant@avara-demo.id',
              fullName: 'Tenant Demo',
              accountStatus: 'ACTIVE',
              deletedAt: null,
              userRoles: [{ role: { code: 'TENANT' } }],
              unitRelationships: [],
            },
          },
        }),
      },
      $queryRaw: vi.fn().mockResolvedValue([]), // Atomic consume returned 0 rows -> already used!
      accessEvent: {
        create: vi.fn().mockResolvedValue({
          id: 'ev-denied',
          method: 'DYNAMIC_QR',
          decision: 'DENIED',
          progress: 'FAILED',
          hasDoorSensor: false,
          reasonCode: 'TOKEN_ALREADY_USED',
          occurredAt: new Date(),
        }),
      },
    };

    const svc = new AccessService(
      prismaMock as never,
      { checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, remaining: 39, retryAfterSeconds: 0 }) } as never,
      { assertUnitAccess: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      new SimulatedNfcCredentialAdapter(),
      { record: vi.fn().mockResolvedValue(undefined) } as never,
      { emitAccessEvent } as never,
    );

    await expect(
      svc.validateQr(
        {
          token: 'avq_already_used_opaque_token_12345',
          accessPointId: 'ap-12a',
          controllerDeviceId: 'dev-12a',
        },
        { ipAddress: '127.0.0.1' },
      ),
    ).rejects.toMatchObject({ code: 'TOKEN_ALREADY_USED' });
    expect(emitAccessEvent).toHaveBeenCalledWith(
      expect.objectContaining({ decision: 'DENIED', reasonCode: 'TOKEN_ALREADY_USED' }),
    );
  });
});

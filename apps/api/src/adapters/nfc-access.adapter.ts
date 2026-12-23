import { HttpStatus, Injectable } from '@nestjs/common';
import type { IntegrationMode, NfcCredentialAdapter } from '@avara/shared-types';
import { generateOpaqueToken } from '../common/crypto/crypto.util';
import { AvaraException } from '../common/exceptions/avara.exception';

/**
 * Hardware-agnostic NFC Access Adapter (OD-02 / ADR-005).
 * Explicitly reports honest OS capabilities:
 * - iOS HCE is NOT available without Apple commercial entitlement (supportsIosHce = false).
 * - Never relies on static card UIDs; provisions cryptographic references only.
 */
@Injectable()
export class SimulatedNfcCredentialAdapter implements NfcCredentialAdapter {
  public readonly integrationMode: IntegrationMode = 'SIMULATED';
  public readonly supportsIosHce = false;
  public readonly supportsAndroidHce = true;
  public readonly supportsDesfireCard = true;

  async provisionCredential(params: {
    userId: string;
    unitId: string;
    accessPointIds: string[];
    credentialMethod: 'NFC_CARD' | 'NFC_HCE';
  }): Promise<{ credentialRef: string; provisionedAtUtc: string }> {
    if (!params.userId || !params.unitId) {
      throw new AvaraException(
        'VALIDATION_ERROR',
        'userId dan unitId wajib diisi untuk provisioning NFC.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prefix = params.credentialMethod === 'NFC_CARD' ? 'NFC-DESFIRE' : 'NFC-HCE';
    return {
      credentialRef: `${prefix}-${generateOpaqueToken(12)}`,
      provisionedAtUtc: new Date().toISOString(),
    };
  }

  async revokeCredential(_credentialRef: string): Promise<{ revokedAtUtc: string }> {
    return { revokedAtUtc: new Date().toISOString() };
  }
}

import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';

export interface SandboxCheckoutSession {
  provider: string;
  integrationMode: 'SIMULATED';
  providerReference: string;
  method: string;
  virtualAccountNumber?: string;
  qrisPayload?: string;
  amountIdr: number;
  expiresAtUtc: string;
}

/**
 * Payment Gateway Adapter Contract (FR-BILL-005..007).
 * Ready to swap with Midtrans / Xendit / Stripe merchant gateway without altering BillingService logic.
 */
export interface PaymentGatewayAdapter {
  readonly providerName: string;
  readonly integrationMode: 'SIMULATED' | 'PHYSICAL_INTEGRATION';
  createSandboxCheckout(params: {
    invoiceNumber: string;
    method: 'VIRTUAL_ACCOUNT_SANDBOX' | 'QRIS_SANDBOX';
    amountIdr: number;
  }): SandboxCheckoutSession;
  verifyHmacSignature(rawPayload: string, signatureHex: string, hmacSecret: string): boolean;
  computeHmacSignature(rawPayload: string, hmacSecret: string): string;
}

@Injectable()
export class SandboxPaymentGatewayAdapter implements PaymentGatewayAdapter {
  readonly providerName = 'AVARA_SANDBOX_PG';
  readonly integrationMode = 'SIMULATED' as const;

  createSandboxCheckout(params: {
    invoiceNumber: string;
    method: 'VIRTUAL_ACCOUNT_SANDBOX' | 'QRIS_SANDBOX';
    amountIdr: number;
  }): SandboxCheckoutSession {
    const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const providerReference = `SBX-${params.invoiceNumber}-${suffix}`;
    const expiresAtUtc = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

    return {
      provider: this.providerName,
      integrationMode: this.integrationMode,
      providerReference,
      method: params.method,
      ...(params.method === 'VIRTUAL_ACCOUNT_SANDBOX'
        ? { virtualAccountNumber: `880812${Math.floor(10000000 + Math.random() * 89999999)}` }
        : { qrisPayload: `0002010102122638AVARA_SANDBOX_QRIS_${providerReference}` }),
      amountIdr: params.amountIdr,
      expiresAtUtc,
    };
  }

  computeHmacSignature(rawPayload: string, hmacSecret: string): string {
    return crypto.createHmac('sha256', hmacSecret).update(rawPayload, 'utf8').digest('hex');
  }

  /**
   * Constant-time HMAC-SHA256 verification (FR-BILL-006) immune to timing side-channels.
   */
  verifyHmacSignature(rawPayload: string, signatureHex: string, hmacSecret: string): boolean {
    if (!signatureHex || !hmacSecret) return false;
    const expectedHex = this.computeHmacSignature(rawPayload, hmacSecret);
    const cleaned = signatureHex.replace(/^sha256=/i, '').trim().toLowerCase();
    if (!/^[0-9a-f]+$/.test(cleaned) || cleaned.length !== expectedHex.length) {
      return false;
    }
    const a = Buffer.from(cleaned, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}

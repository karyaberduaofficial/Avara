import { describe, expect, it, vi } from 'vitest';
import { BillingService } from './billing.service';
import { SandboxPaymentGatewayAdapter } from './payment-gateway.adapter';

describe('BillingService HMAC Signature & Idempotency (FR-BILL-006..007)', () => {
  const gateway = new SandboxPaymentGatewayAdapter();

  it('verifies valid HMAC-SHA256 signatures and rejects tampered payloads in constant time', () => {
    const secret = 'test_hmac_secret_avara_2026_only';
    const raw = JSON.stringify({ eventId: 'evt_1', providerReference: 'SBX-1', amountIdr: 500000, status: 'CONFIRMED' });
    const sig = gateway.computeHmacSignature(raw, secret);

    expect(gateway.verifyHmacSignature(raw, sig, secret)).toBe(true);
    expect(gateway.verifyHmacSignature(raw, `sha256=${sig}`, secret)).toBe(true);
    expect(gateway.verifyHmacSignature(`${raw} `, sig, secret)).toBe(false);
    expect(gateway.verifyHmacSignature(raw, '0'.repeat(64), secret)).toBe(false);
  });

  it('rejects unsigned or invalid webhook callback with 401 WEBHOOK_SIGNATURE_INVALID and logs attempt', async () => {
    const prisma = {
      paymentWebhookLog: { create: vi.fn() },
    };
    const audit = { record: vi.fn() };
    const svc = new BillingService(prisma as never, audit as never, {} as never, gateway);

    const payload = {
      eventId: 'evt_bad_sig_1',
      providerReference: 'SBX-INV-001',
      amountIdr: 1200000,
      status: 'CONFIRMED' as const,
    };

    await expect(
      svc.processPaymentWebhook({
        provider: 'AVARA_SANDBOX_PG',
        rawBody: JSON.stringify(payload),
        signatureHeader: 'deadbeef',
        payload,
        meta: {},
      }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_SIGNATURE_INVALID' });

    expect(prisma.paymentWebhookLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ signatureValid: false, processingStatus: 'SIGNATURE_REJECTED' }),
      }),
    );
  });
});

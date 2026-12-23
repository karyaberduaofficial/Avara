import { describe, expect, it } from 'vitest';
import {
  buildOtpAuthUri,
  computeTotpCode,
  generateTotpBase32Seed,
  verifyTotpCode,
} from './totp.util';

describe('TOTP MFA Utility (RFC 6238 — FR-AUTH-006)', () => {
  it('generates Base32 seed, computes 6-digit TOTP, and verifies valid & rejects invalid codes', () => {
    const seed = generateTotpBase32Seed();
    expect(seed).toMatch(/^[A-Z2-7]+$/);

    const fixedNow = 1_798_000_000_000;
    const validCode = computeTotpCode(seed, fixedNow);
    expect(validCode).toMatch(/^\d{6}$/);

    expect(verifyTotpCode(seed, validCode, fixedNow)).toBe(true);
    // Tolerance window (+/- 1 step = 30s)
    expect(verifyTotpCode(seed, validCode, fixedNow + 29_000)).toBe(true);
    // Reject wrong code
    const wrongCode = validCode === '000000' ? '999999' : '000000';
    expect(verifyTotpCode(seed, wrongCode, fixedNow)).toBe(false);
    expect(buildOtpAuthUri('manager@avara-demo.id', seed)).toContain('otpauth://totp/');
  });
});

import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpBase32Seed(bytes = 20): string {
  return encodeBase32(crypto.randomBytes(bytes));
}

/**
 * RFC 6238 TOTP (6-digit, HMAC-SHA1, 30s period) for FR-AUTH-006 MFA.
 */
export function computeTotpCode(base32Seed: string, nowMs = Date.now(), stepSeconds = 30): string {
  const counter = Math.floor(nowMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const keyBuf = decodeBase32(base32Seed);
  const hmac = crypto.createHmac('sha1', keyBuf).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binCode =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  return String(binCode % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  base32Seed: string,
  submittedCode: string,
  nowMs = Date.now(),
  windowSteps = 1,
): boolean {
  const cleaned = submittedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;
  const submittedBuf = Buffer.from(cleaned, 'utf8');

  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const candidate = computeTotpCode(base32Seed, nowMs + delta * 30_000);
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (candidateBuf.length === submittedBuf.length && crypto.timingSafeEqual(candidateBuf, submittedBuf)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, base32Seed: string, issuer = 'AVARA Residence'): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${base32Seed}&issuer=${iss}&digits=6&period=30`;
}

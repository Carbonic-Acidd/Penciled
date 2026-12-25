import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, hashToken, randomToken } from './crypto.js';

process.env.TOKEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

describe('crypto', () => {
  it('round-trips encryption and never stores the plain text', () => {
    const sealed = encrypt('canvas-token-123');
    expect(sealed).not.toContain('canvas-token-123');
    expect(decrypt(sealed)).toBe('canvas-token-123');
    expect(encrypt('x')).not.toBe(encrypt('x'));
  });

  it('rejects tampered ciphertext', () => {
    const [iv, tag, data] = encrypt('secret').split('.');
    const flipped = Buffer.from(data, 'base64url');
    flipped[0] ^= 1;
    expect(() => decrypt([iv, tag, flipped.toString('base64url')].join('.'))).toThrow();
  });

  it('rejects a truncated auth tag', () => {
    const [iv, tag, data] = encrypt('secret').split('.');
    const short = Buffer.from(tag, 'base64url').subarray(0, 4).toString('base64url');
    expect(() => decrypt([iv, short, data].join('.'))).toThrow();
  });

  it('makes distinct tokens with stable hashes', () => {
    const t = randomToken();
    expect(t).not.toBe(randomToken());
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).toHaveLength(64);
  });
});

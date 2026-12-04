import { describe, it, expect } from 'vitest';
import { createCrypto, parseKeyRing } from '../src/lib/crypto.js';
import { makeCrypto, testKeys } from './helpers/app.js';

describe('crypto (SE-04, SE-06 blind index)', () => {
  it('SE-04: round trip, new writes use the active key, old key still reads after rotation', () => {
    const oldWriter = makeCrypto('k1');
    const stored = oldWriter.encrypt('1234567890123');
    expect(stored.startsWith('v1:k1:')).toBe(true);
    expect(stored).not.toContain('1234567890123');

    const rotated = makeCrypto('k2');
    expect(rotated.decrypt(stored)).toBe('1234567890123'); // old kid still readable
    const fresh = rotated.encrypt('1234567890123');
    expect(fresh.startsWith('v1:k2:')).toBe(true);
    expect(rotated.needsRotation(stored)).toBe(true);
    expect(rotated.needsRotation(fresh)).toBe(false);
    expect(rotated.decrypt(fresh)).toBe('1234567890123');
  });

  it('the same plaintext never produces the same ciphertext (random IV)', () => {
    const c = makeCrypto();
    expect(c.encrypt('x')).not.toBe(c.encrypt('x'));
  });

  it('JSON values and unicode round trip', () => {
    const c = makeCrypto();
    const value = { nid: '1990123456789', name: 'রহিম', n: [1, 2] };
    expect(c.decryptJson(c.encryptJson(value))).toEqual(value);
  });

  it('tampering, a wrong key and a removed key are all detected', () => {
    const c = makeCrypto();
    const parts = c.encrypt('secret').split(':');
    const flipped = [...parts];
    flipped[4] = Buffer.from(Buffer.from(parts[4], 'base64').map((b) => b ^ 1)).toString('base64');
    expect(() => c.decrypt(flipped.join(':'))).toThrow();
    const other = createCrypto({
      keys: { k1: Buffer.alloc(32, 7) },
      activeKid: 'k1',
      blindKey: Buffer.alloc(32),
    });
    expect(() => other.decrypt(parts.join(':'))).toThrow();
    const noK1 = createCrypto({
      keys: { k2: testKeys.k2 },
      activeKid: 'k2',
      blindKey: Buffer.alloc(32),
    });
    expect(() => noK1.decrypt(parts.join(':'))).toThrow(/Unknown encryption key/);
    expect(() => c.decrypt('garbage')).toThrow();
  });

  it('blind index is deterministic, key dependent and survives rotation', () => {
    const a = makeCrypto('k1');
    const b = makeCrypto('k2');
    expect(a.blindIndex('1234567890')).toBe(b.blindIndex('1234567890'));
    expect(a.blindIndex('1234567890')).not.toBe(a.blindIndex('1234567891'));
    const differentKey = createCrypto({
      keys: testKeys,
      activeKid: 'k1',
      blindKey: Buffer.alloc(32, 3),
    });
    expect(differentKey.blindIndex('1234567890')).not.toBe(a.blindIndex('1234567890'));
    expect(a.blindIndex('1234567890')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('key ring parsing needs 32-byte keys', () => {
    expect(
      Object.keys(
        parseKeyRing(
          `a:${Buffer.alloc(32).toString('base64')},b:${Buffer.alloc(32, 1).toString('base64')}`,
        ),
      ),
    ).toEqual(['a', 'b']);
    expect(() => parseKeyRing(`a:${Buffer.alloc(16).toString('base64')}`)).toThrow(/32 bytes/);
    expect(() => createCrypto({ keys: {}, activeKid: 'x', blindKey: Buffer.alloc(32) })).toThrow(
      /not in the key ring/,
    );
  });
});

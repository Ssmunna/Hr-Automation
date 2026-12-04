import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/**
 * Application-level encryption for bank account numbers, NID and integration secrets
 * (10-security-audit-backup.md §4). AES-256-GCM, format `v1:<kid>:<iv>:<tag>:<data>` (base64).
 * `keys` is a ring { kid: Buffer(32) }; new writes use `activeKid`, old ciphertext stays readable.
 * `blindKey` is a separate, stable key for the HMAC blind index (duplicate detection without decrypting).
 */
export function createCrypto({ keys, activeKid, blindKey }) {
  const active = keys[activeKid];
  if (!active) throw new Error(`Active key "${activeKid}" is not in the key ring`);

  const b64 = (buf) => buf.toString('base64');

  function encrypt(plain) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', active, iv);
    const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    return ['v1', activeKid, b64(iv), b64(cipher.getAuthTag()), b64(data)].join(':');
  }

  function decrypt(text) {
    const [version, kid, iv, tag, data] = String(text).split(':');
    if (version !== 'v1' || !data) throw new Error('Unrecognised ciphertext format');
    const key = keys[kid];
    if (!key) throw new Error(`Unknown encryption key "${kid}"`);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString(
      'utf8',
    );
  }

  return {
    encrypt,
    decrypt,
    encryptJson: (value) => encrypt(JSON.stringify(value)),
    decryptJson: (text) => JSON.parse(decrypt(text)),
    /** The key id a ciphertext was written with, for the re-encryption job after a rotation. */
    keyIdOf: (text) => String(text).split(':')[1],
    needsRotation: (text) => String(text).split(':')[1] !== activeKid,
    /** Deterministic: the same value always gives the same index. Callers normalise first (digits only for accounts). */
    blindIndex: (value) => createHmac('sha256', blindKey).update(String(value)).digest('hex'),
  };
}

/** "kid1:base64key,kid2:base64key" → { kid1: Buffer, … }. Each key must be 32 bytes. */
export function parseKeyRing(text) {
  const keys = {};
  for (const part of String(text).split(',').filter(Boolean)) {
    const i = part.indexOf(':');
    const kid = part.slice(0, i);
    const key = Buffer.from(part.slice(i + 1), 'base64');
    if (!kid || key.length !== 32)
      throw new Error(`Encryption key "${kid}" must be 32 bytes (base64)`);
    keys[kid] = key;
  }
  return keys;
}

export function cryptoFromEnv(env) {
  return createCrypto({
    keys: parseKeyRing(env.SAF_ENC_KEYS),
    activeKid: env.SAF_ENC_ACTIVE_KID,
    blindKey: Buffer.from(env.SAF_BLIND_INDEX_KEY, 'base64'),
  });
}

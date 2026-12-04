import { hash, verify } from '@node-rs/argon2';
import { AppError } from './errors.js';

// argon2id: 19 MiB, 2 iterations, 1 lane (10-security-audit-backup.md §2).
const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 };

const COMMON = new Set(
  `password,password1,password12,password123,passw0rd123,1234567890,12345678910,qwertyuiop,qwerty12345,qwerty123456,iloveyou123,welcome123,welcome1234,admin12345,administrator,letmein1234,abc1234567,abcd123456,1q2w3e4r5t,123456789a,secondsource,second-source,changeme123,bangladesh,bangladesh1,dhaka12345`.split(
    ',',
  ),
);

export const hashPassword = (plain) => hash(plain, OPTIONS);

export async function verifyPassword(stored, plain) {
  try {
    return await verify(stored, plain);
  } catch {
    return false;
  }
}

// Hash of a random string, so unknown emails cost the same time as wrong passwords.
export const DUMMY_HASH = await hashPassword('dummy-password-for-timing');

export function assertPasswordAllowed(plain) {
  if (COMMON.has(plain.toLowerCase())) {
    throw new AppError('VALIDATION_FAILED', 'This password is too common', [
      { path: 'body.password', message: 'Choose a less common password' },
    ]);
  }
}

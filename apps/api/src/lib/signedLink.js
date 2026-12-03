import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from './errors.js';
import { clock } from './time.js';

const TTL_MS = 5 * 60 * 1000;

const sign = (secret, payload) =>
  createHmac('sha256', `file-link:${secret}`).update(payload).digest('base64url');

/** Short-lived link bound to one file and one user: `<payload>.<signature>`. */
export function createFileToken(secret, { fileId, userId }) {
  const expiresAt = new Date(clock.now().getTime() + TTL_MS);
  const payload = Buffer.from(
    JSON.stringify({ f: fileId, u: userId, e: expiresAt.getTime() }),
  ).toString('base64url');
  return { token: `${payload}.${sign(secret, payload)}`, expiresAt };
}

export function verifyFileToken(secret, token) {
  const [payload, signature] = String(token ?? '').split('.');
  const expected = sign(secret, payload ?? '');
  const valid =
    signature &&
    signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid) throw new AppError('TOKEN_INVALID', 'This link is not valid');
  const { f, u, e } = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (clock.now().getTime() > e) throw new AppError('TOKEN_INVALID', 'This link has expired');
  return { fileId: f, userId: u };
}

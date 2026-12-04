import { randomUUID } from 'node:crypto';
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

// ---- Upload tokens for public pages ------------------------------------------------------------------

const UPLOAD_TTL_MS = 30 * 60 * 1000;

/** Lets one candidate session upload files for one scope (a circular, or an application being edited). `tid` tags the files. */
export function createUploadToken(secret, { scope }) {
  const tid = randomUUID();
  const payload = Buffer.from(
    JSON.stringify({ k: 'up', s: scope, t: tid, e: clock.now().getTime() + UPLOAD_TTL_MS }),
  ).toString('base64url');
  return { token: `${payload}.${sign(secret, payload)}`, tid };
}

export function verifyUploadToken(secret, token) {
  const [payload, signature] = String(token ?? '').split('.');
  const expected = sign(secret, payload ?? '');
  const valid =
    signature &&
    signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid)
    throw new AppError('TOKEN_INVALID', 'The upload session is not valid. Reload the page.');
  const { k, s, t, e } = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (k !== 'up' || clock.now().getTime() > e)
    throw new AppError('TOKEN_INVALID', 'The upload session expired. Reload the page.');
  return { scope: s, tid: t };
}

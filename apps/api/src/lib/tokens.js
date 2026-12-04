import { createHash, randomBytes } from 'node:crypto';
import { clock } from './time.js';

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const newSecret = () => randomBytes(32).toString('base64url');

const TTL_MS = {
  STAFF_INVITE: 24 * 3600 * 1000,
  PASSWORD_RESET: 3600 * 1000,
};

/** Creates a single-use token; only the sha256 is stored. Returns the raw value for the link. */
export async function issueToken(
  tx,
  { purpose, subjectType, subjectId, ttlMs = TTL_MS[purpose], maxUses = 1, revokeOld = true },
) {
  // A new invite or reset replaces the previous live one (unless the caller keeps old links alive, like status links).
  if (revokeOld)
    await tx.actionToken.updateMany({
      where: { purpose, subjectType, subjectId, usedAt: null, revokedAt: null },
      data: { revokedAt: clock.now() },
    });
  const raw = newSecret();
  await tx.actionToken.create({
    data: {
      purpose,
      tokenHash: sha256(raw),
      subjectType,
      subjectId,
      maxUses,
      expiresAt: new Date(clock.now().getTime() + ttlMs),
    },
  });
  return raw;
}

/** Marks a token used and returns it, or null when it is unknown, expired, revoked or already used. */
export async function consumeToken(tx, { purpose, raw }) {
  const now = clock.now();
  const hash = sha256(String(raw ?? ''));
  const { count } = await tx.actionToken.updateMany({
    where: { tokenHash: hash, purpose, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now, useCount: { increment: 1 } },
  });
  if (count !== 1) return null;
  return tx.actionToken.findUnique({ where: { tokenHash: hash } });
}

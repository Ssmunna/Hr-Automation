import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { hit } from '../../lib/rateLimit.js';
import { emit } from '../../lib/outbox.js';
import { consumeToken, issueToken, newSecret, sha256 } from '../../lib/tokens.js';
import {
  DUMMY_HASH,
  assertPasswordAllowed,
  hashPassword,
  verifyPassword,
} from '../../lib/password.js';
import { audit } from '../audit/audit.service.js';

export const SESSION_IDLE_MS = 8 * 3600 * 1000;
export const SESSION_ABSOLUTE_MS = 7 * 24 * 3600 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const INVALID_LOGIN = 'Invalid email or password';

export function createAuthService({ prisma, redis }) {
  async function createSession(tx, userId, { ip, userAgent }) {
    const raw = newSecret();
    const now = clock.now();
    await tx.session.create({
      data: {
        userId,
        tokenHash: sha256(raw),
        ip: ip ?? null,
        userAgent: userAgent?.slice(0, 400) ?? null,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
      },
    });
    return raw;
  }

  async function revokeAllSessions(tx, userId) {
    await tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: clock.now() },
    });
  }

  async function setPassword(tx, userId, plain) {
    assertPasswordAllowed(plain);
    await tx.user.update({
      where: { id: userId },
      data: {
        passwordHash: await hashPassword(plain),
        failedLoginCount: 0,
        lockedUntil: null,
        mustChangePassword: false,
      },
    });
  }

  return {
    createSession,
    revokeAllSessions,

    /** Issues the invite link token for a user and queues `auth.invited`. Called by the users module and the seed. */
    async issueInvite(tx, user) {
      const raw = await issueToken(tx, {
        purpose: 'STAFF_INVITE',
        subjectType: 'USER',
        subjectId: user.id,
      });
      await emit(
        tx,
        'auth.invited',
        { entityType: 'User', entityId: user.id },
        { userId: user.id, token: raw },
      );
      return raw;
    },

    /** Resolves a cookie value to { ctx } or null. Sliding idle timeout, absolute 7 days. */
    async resolveSession(raw) {
      if (!raw) return null;
      const now = clock.now();
      const session = await prisma.session.findUnique({
        where: { tokenHash: sha256(raw) },
        include: { user: true },
      });
      if (!session || session.revokedAt || session.expiresAt <= now) return null;
      if (now.getTime() - session.lastSeenAt.getTime() > SESSION_IDLE_MS) return null;
      if (session.user.status !== 'ACTIVE') return null;
      if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
        await prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
      }
      return { userId: session.userId, sessionId: session.id };
    },

    async login(ctx, { email, password }, client) {
      await hit(redis, `login:ip:${ctx.ip}`, { limit: 10, windowSec: 60 });
      await hit(redis, `login:email:${email}`, { limit: 5, windowSec: 60 });

      const user = await prisma.user.findUnique({ where: { email } });
      const usable = user && user.status === 'ACTIVE' && user.passwordHash;
      const now = clock.now();

      if (usable && user.lockedUntil && user.lockedUntil > now) {
        throw new AppError(
          'RATE_LIMITED',
          'Account temporarily locked. Try again in a few minutes.',
        );
      }
      const ok = await verifyPassword(usable ? user.passwordHash : DUMMY_HASH, password);
      if (!usable || !ok) {
        if (usable) {
          const failures = user.failedLoginCount + 1;
          const lock = failures >= MAX_FAILURES;
          await prisma.$transaction(async (tx) => {
            await tx.user.update({
              where: { id: user.id },
              data: lock
                ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCK_MS) }
                : { failedLoginCount: failures },
            });
            await audit(tx, null, {
              action: lock ? 'auth.locked' : 'auth.login_failed',
              entityType: 'User',
              entityId: user.id,
            });
          });
        }
        throw new AppError('UNAUTHENTICATED', INVALID_LOGIN);
      }

      return prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
        });
        const token = await createSession(tx, user.id, client);
        await audit(
          tx,
          { ...ctx, userId: user.id },
          { action: 'auth.login', entityType: 'User', entityId: user.id },
        );
        return { token, user };
      });
    },

    async logout(ctx) {
      if (!ctx?.sessionId) return;
      await prisma.session.updateMany({
        where: { id: ctx.sessionId, revokedAt: null },
        data: { revokedAt: clock.now() },
      });
    },

    async me(ctx) {
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: ctx.userId },
        include: {
          roles: {
            include: { role: { include: { permissions: { include: { permission: true } } } } },
          },
        },
      });
      const permissions = new Set();
      const departmentPermissions = {};
      for (const ur of user.roles) {
        for (const rp of ur.role.permissions) {
          const key = rp.permission.key;
          if (ur.departmentId == null) permissions.add(key);
          else (departmentPermissions[key] ??= []).push(ur.departmentId);
        }
      }
      return {
        user: { id: user.id, email: user.email, name: user.name },
        roles: user.roles.map((ur) => ({ key: ur.role.key, departmentId: ur.departmentId })),
        permissions: [...permissions].sort(),
        departmentPermissions,
      };
    },

    /** Always succeeds from the caller's point of view (no account enumeration). */
    async forgotPassword(ctx, { email }) {
      try {
        await hit(redis, `forgot:${email}`, { limit: 3, windowSec: 3600 });
      } catch (e) {
        if (e.code === 'RATE_LIMITED') return; // stay silent: the response must not differ
        throw e;
      }
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user || user.status !== 'ACTIVE') return;
      await prisma.$transaction(async (tx) => {
        const raw = await issueToken(tx, {
          purpose: 'PASSWORD_RESET',
          subjectType: 'USER',
          subjectId: user.id,
        });
        await emit(
          tx,
          'auth.password_reset_requested',
          { entityType: 'User', entityId: user.id },
          { userId: user.id, token: raw },
        );
        await audit(tx, ctx, {
          action: 'auth.password_reset_requested',
          entityType: 'User',
          entityId: user.id,
        });
      });
    },

    async resetPassword(ctx, { token, password }) {
      return prisma.$transaction(async (tx) => {
        const t = await consumeToken(tx, { purpose: 'PASSWORD_RESET', raw: token });
        if (!t) throw new AppError('TOKEN_INVALID', 'This link is invalid or has expired');
        await setPassword(tx, t.subjectId, password);
        await revokeAllSessions(tx, t.subjectId);
        await audit(
          tx,
          { ...ctx, userId: t.subjectId },
          { action: 'auth.password_reset', entityType: 'User', entityId: t.subjectId },
        );
      });
    },

    async acceptInvite(ctx, { token, password }, client) {
      return prisma.$transaction(async (tx) => {
        const t = await consumeToken(tx, { purpose: 'STAFF_INVITE', raw: token });
        if (!t) throw new AppError('TOKEN_INVALID', 'This link is invalid or has expired');
        await setPassword(tx, t.subjectId, password);
        const user = await tx.user.update({
          where: { id: t.subjectId },
          data: { status: 'ACTIVE' },
        });
        const raw = await createSession(tx, user.id, client);
        await audit(
          tx,
          { ...ctx, userId: user.id },
          { action: 'auth.invite_accepted', entityType: 'User', entityId: user.id },
        );
        return { token: raw, user };
      });
    },
  };
}

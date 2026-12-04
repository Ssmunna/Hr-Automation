import { PrismaClient } from '@prisma/client';
import { Writable } from 'node:stream';
import request from 'supertest';
import { buildApp } from '../../src/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createMemoryStorage } from '../../src/lib/storage.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createAccessService } from '../../src/modules/auth/access.js';
import { createCrypto } from '../../src/lib/crypto.js';
import { hashPassword } from '../../src/lib/password.js';

export const env = {
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:5173',
  APP_VERSION: 'test',
  SESSION_SECRET: 'x'.repeat(40),
  TELEGRAM_BOT_TOKEN: 'test-token',
  TELEGRAM_BOT_USERNAME: 'saf_test_bot',
  TELEGRAM_WEBHOOK_SECRET: 'telegram-test-secret',
};

/** Fixed keys for tests; a second key exists so rotation can be exercised. */
export const testKeys = { k1: Buffer.alloc(32, 1), k2: Buffer.alloc(32, 2) };
export const makeCrypto = (activeKid = 'k1') =>
  createCrypto({ keys: testKeys, activeKid, blindKey: Buffer.alloc(32, 9) });

export const hasDb = Boolean(process.env.DATABASE_URL);
export const PASSWORD = 'correct horse battery';
/** Sent on every state-changing request, like the web app does. */
export const CSRF = { 'X-Requested-With': 'saf-web' };

/** Captures everything the logger writes. */
export function logCapture() {
  const lines = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  return { lines, logger: createLogger({ level: 'info', destination }) };
}

/** Minimal Redis stand-in: counters with expiry (the rate limiter only needs these). */
export function fakeRedis() {
  const data = new Map();
  return {
    data,
    ping: async () => 'PONG',
    incr: async (k) => {
      const n = (data.get(k) ?? 0) + 1;
      data.set(k, n);
      return n;
    },
    expire: async () => 1,
    get: async (k) => (data.has(k) ? String(data.get(k)) : null),
    set: async (k, v, ...opts) => {
      if (opts.includes('NX') && data.has(k)) return null;
      data.set(k, v);
      return 'OK';
    },
    del: async (k) => data.delete(k),
    flushall: async () => data.clear(),
  };
}

export function makeApp(overrides = {}) {
  const { lines, logger } = logCapture();
  const prisma = overrides.prisma ?? (hasDb ? new PrismaClient() : undefined);
  const storage = overrides.storage ?? createMemoryStorage();
  const redis = overrides.redis ?? fakeRedis();
  const crypto = overrides.crypto ?? makeCrypto();
  const app = buildApp({ env, logger, prisma, redis, storage, crypto, ...overrides });
  const access = createAccessService({ prisma, redis });
  const auth = createAuthService({ prisma, redis, access });
  return { app, logs: lines, prisma, storage, redis, auth, access, crypto };
}

export async function createUser(prisma, email, { status = 'ACTIVE', password = PASSWORD } = {}) {
  const passwordHash = status === 'ACTIVE' ? await hashPassword(password) : null;
  return prisma.user.upsert({
    where: { email },
    update: { status, passwordHash, failedLoginCount: 0, lockedUntil: null },
    create: { email, name: email, status, passwordHash },
  });
}

/** Opens a real session and returns the Cookie header value. */
export async function sessionCookie(ctx, userId) {
  const token = await ctx.auth.createSession(ctx.prisma, userId, {
    ip: '127.0.0.1',
    userAgent: 'test',
  });
  return `saf_sid=${token}`;
}

export const post = (app, path, cookie) => {
  const r = request(app).post(path).set(CSRF);
  return cookie ? r.set('Cookie', cookie) : r;
};

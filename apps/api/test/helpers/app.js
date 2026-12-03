import { PrismaClient } from '@prisma/client';
import { Writable } from 'node:stream';
import { buildApp } from '../../src/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createMemoryStorage } from '../../src/lib/storage.js';

export const env = {
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:5173',
  APP_VERSION: 'test',
  SESSION_SECRET: 'x'.repeat(40),
};

export const hasDb = Boolean(process.env.DATABASE_URL);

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

/** Test users sign in with the `x-test-user` header until real sessions exist (F-05). */
export function makeApp(overrides = {}) {
  const { lines, logger } = logCapture();
  const prisma = overrides.prisma ?? (hasDb ? new PrismaClient() : undefined);
  const storage = overrides.storage ?? createMemoryStorage();
  const redis = overrides.redis ?? { ping: async () => 'PONG' };
  const app = buildApp({
    env,
    logger,
    prisma,
    redis,
    storage,
    authenticate: (req) => {
      const userId = req.get('x-test-user');
      if (userId) req.ctx = { userId };
    },
    ...overrides,
  });
  return { app, logs: lines, prisma, storage };
}

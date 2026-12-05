import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { makeApp, hasDb, logCapture, CSRF } from './helpers/app.js';
import { loadEnv } from '../src/config/env.js';
import { healthSchema } from '@saf/schemas';

describe('env', () => {
  it('exits with a readable message on invalid config', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exit');
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => loadEnv({ SESSION_SECRET: 'short' })).toThrow('exit');
    expect(error.mock.calls[0][0]).toMatch(/SESSION_SECRET must be at least 32/);
    exit.mockRestore();
    error.mockRestore();
  });
});

describe('error format and request id', () => {
  it('returns the standard envelope with a request id for unknown routes', async () => {
    const { app } = makeApp({ prisma: {} });
    const res = await request(app).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND' });
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('maps validation failures to VALIDATION_FAILED with paths', async () => {
    const { app } = makeApp({ prisma: {} });
    const res = await request(app).post('/api/v1/auth/login').set(CSRF).send({ email: 'nope' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details[0].path).toBe('body.email');
  });

  it('requires a session for files', async () => {
    const { app } = makeApp({ prisma: {} });
    const res = await request(app).get('/api/v1/files/download?t=abcdefghijk');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('logging (SE-05)', () => {
  it('never logs cookies, tokens or passwords', async () => {
    const { app, logs } = makeApp({ prisma: {} });
    await request(app)
      .post('/api/v1/auth-probe?token=SECRET-QUERY-TOKEN')
      .set(CSRF)
      .set('Cookie', 'saf_sid=SECRET-COOKIE')
      .set('Authorization', 'Bearer SECRET-BEARER')
      .send({ password: 'SECRET-PASSWORD' });
    const out = logs.join('');
    expect(out).toContain('"request"'.replace(/"/g, '')); // a request line was written
    for (const secret of [
      'SECRET-QUERY-TOKEN',
      'SECRET-COOKIE',
      'SECRET-BEARER',
      'SECRET-PASSWORD',
    ]) {
      expect(out).not.toContain(secret);
    }
  });

  it('redacts sensitive keys in structured logs', () => {
    const { logger, lines } = logCapture();
    logger.info(
      {
        user: { password: 'P1', token: 'T1', accountNumber: 'A1', nid: 'N1' },
        req: { headers: { cookie: 'C1' } },
      },
      'x',
    );
    const out = lines.join('');
    for (const s of ['P1', 'T1', 'A1', 'N1', 'C1']) expect(out).not.toContain(s);
  });
});

describe('GET /api/v1/health', () => {
  it('reports ok when storage and redis answer (fake db)', async () => {
    const prisma = { $queryRaw: async () => [{ '?column?': 1 }] };
    const { app } = makeApp({ prisma });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(healthSchema.parse(res.body).checks).toEqual({
      database: 'ok',
      redis: 'ok',
      storage: 'ok',
    });
  });

  it('says the worker is stalled (status degraded, API still 200) when a message has waited over a minute', async () => {
    const prisma = { $queryRaw: async () => [{ s: 300, n: 0 }] };
    const { app } = makeApp({ prisma });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(healthSchema.parse(res.body)).toMatchObject({ status: 'degraded', worker: 'stalled' });
    const fine = makeApp({ prisma: { $queryRaw: async () => [{ s: 2, n: 0 }] } });
    expect((await request(fine.app).get('/api/v1/health')).body).toMatchObject({
      status: 'ok',
      worker: 'ok',
    });
  });

  it('answers 503 and names the failing dependency', async () => {
    const prisma = { $queryRaw: async () => [] };
    const storage = { bucket: 'x', ping: async () => Promise.reject(new Error('down')) };
    const { app } = makeApp({ prisma, storage });
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      status: 'degraded',
      checks: { storage: 'down', database: 'ok' },
    });
  });

  it.skipIf(!hasDb)('works against the real database', async () => {
    const { app, prisma } = makeApp();
    const res = await request(app).get('/api/v1/health');
    expect(res.body.checks.database).toBe('ok');
    await prisma.$disconnect();
  });
});

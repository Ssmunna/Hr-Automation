import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie, CSRF } from './helpers/app.js';
import { session } from '../src/middleware/session.js';
import { idempotent } from '../src/middleware/idempotency.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

describe.skipIf(!hasDb)('idempotency middleware (SE-06)', () => {
  const ctx = makeApp();
  const { prisma, redis } = ctx;
  let cookie;
  let hits = 0;
  let slow = false;

  const app = express();
  app.use(session(ctx.auth, ctx.access, 'saf_sid'));
  app.use(express.json());
  app.post('/approve', idempotent(ctx, { required: false }), async (req, res) => {
    hits += 1;
    if (slow) await new Promise((r) => setTimeout(r, 150));
    res.status(201).json({ data: { n: hits, amount: req.body.amount } });
  });
  app.post('/must', idempotent(ctx, { required: true }), (req, res) => res.json({ ok: true }));
  app.post('/boom', idempotent(ctx), (req, res) => {
    hits += 1;
    res.status(hits === 1 ? 500 : 200).json({ data: { hits } });
  });
  app.use(errorHandler({ error() {} }));

  beforeAll(async () => {
    cookie = await sessionCookie(ctx, (await createUser(prisma, 'idem@example.test')).id);
  });
  afterEach(async () => {
    hits = 0;
    slow = false;
    await redis.flushall();
  });
  afterAll(() => prisma.$disconnect());

  const call = (body, key) => {
    const r = request(app).post('/approve').set(CSRF).set('Cookie', cookie).send(body);
    return key ? r.set('Idempotency-Key', key) : r;
  };
  const fresh = () => `key-${Math.random().toString(36).slice(2, 12)}`;

  it('SE-06: the same key and body replays the first response and runs once', async () => {
    const key = fresh();
    const first = await call({ amount: 5 }, key);
    const again = await call({ amount: 5 }, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(again.headers['idempotent-replay']).toBe('true');
    expect(hits).toBe(1);
  });

  it('SE-06: the same key with a different body is a 409', async () => {
    const key = fresh();
    await call({ amount: 5 }, key);
    const res = await call({ amount: 6 }, key);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(hits).toBe(1);
  });

  it('without a key the handler just runs each time; a required key is enforced; a bad key is refused', async () => {
    await call({ amount: 1 });
    await call({ amount: 1 });
    expect(hits).toBe(2);
    const miss = await request(app).post('/must').set(CSRF).set('Cookie', cookie).send({});
    expect(miss.status).toBe(400);
    const bad = await call({ amount: 1 }, 'x');
    expect(bad.status).toBe(400);
  });

  it('two simultaneous requests with one key: one runs, the other is told to wait (409)', async () => {
    slow = true;
    const key = fresh();
    const [a, b] = await Promise.all([call({ amount: 1 }, key), call({ amount: 1 }, key)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(hits).toBe(1);
  });

  it('keys are per user, and a server error is not stored so a retry can succeed', async () => {
    const key = fresh();
    const other = await sessionCookie(ctx, (await createUser(prisma, 'idem2@example.test')).id);
    await call({ amount: 1 }, key);
    const theirs = await request(app)
      .post('/approve')
      .set(CSRF)
      .set('Cookie', other)
      .set('Idempotency-Key', key)
      .send({ amount: 1 });
    expect(theirs.status).toBe(201);
    expect(hits).toBe(2);
    hits = 0;
    const k2 = fresh();
    const post = () =>
      request(app)
        .post('/boom')
        .set(CSRF)
        .set('Cookie', cookie)
        .set('Idempotency-Key', k2)
        .send({});
    expect((await post()).status).toBe(500);
    await new Promise((r) => setTimeout(r, 50));
    expect((await post()).status).toBe(200);
  });
});

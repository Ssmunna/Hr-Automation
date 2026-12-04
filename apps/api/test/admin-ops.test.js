import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { registerActionType } from '../src/modules/scheduler/types.js';

describe.skipIf(!hasDb)('Scheduled actions, delivery log and rules (H-20)', () => {
  const queues = { raw: new Map(), add: async () => {}, remove: async () => {} };
  const ctx = makeApp({ queues });
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  // Its own type, so bulk operations here never touch other suites' rows in the shared test database.
  const type = `test.ops.${run}`;
  registerActionType(type, { permission: 'application.reject', handler: async () => {} });
  let hr, other, cookie, otherCookie;
  const get = (path, c = cookie) => request(app).get(`/api/v1${path}`).set('Cookie', c);
  const action = (over = {}) =>
    prisma.scheduledAction.create({
      data: {
        type,
        entityType: 'Application',
        entityId: randomUUID(),
        runAt: new Date(Date.now() + 20 * 3600000),
        payload: {},
        idempotencyKey: `t:${run}:${randomUUID()}`,
        status: 'ENQUEUED',
        ...over,
        ...(over.status === 'ON_HOLD'
          ? { heldById: hr.id, holdReason: 'on hold in the test' }
          : {}),
      },
    });

  beforeAll(async () => {
    hr = await createUser(prisma, `ao-hr-${run}@example.test`);
    other = await createUser(prisma, `ao-other-${run}@example.test`);
    for (const [u, key] of [
      [hr, 'HR'],
      [other, 'CV_SORTER'],
    ]) {
      await prisma.userRole.deleteMany({ where: { userId: u.id } });
      await prisma.userRole.create({
        data: {
          userId: u.id,
          roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        },
      });
    }
    await ctx.access.invalidateAll();
    cookie = await sessionCookie(ctx, hr.id);
    otherCookie = await sessionCookie(ctx, other.id);
  });
  afterAll(() => prisma.$disconnect());

  it('lists scheduled actions filtered by type, status and date, for people with job.monitor', async () => {
    const soon = await action({ runAt: new Date(Date.now() + 3600000) });
    const later = await action({ runAt: new Date(Date.now() + 40 * 3600000), status: 'ON_HOLD' });
    await action({ type: 'interview.complete', runAt: new Date(Date.now() + 3600000) });
    const ids = async (qs) => (await get(`/scheduled-actions?${qs}`)).body.data.map((r) => r.id);
    expect(await ids(`type=${type}&status=ON_HOLD`)).toContain(later.id);
    expect(await ids(`type=${type}&status=ON_HOLD`)).not.toContain(soon.id);
    const from = new Date(Date.now() + 30 * 3600000).toISOString();
    expect(await ids(`type=${type}&from=${from}`)).toContain(later.id);
    expect(await ids(`type=${type}&from=${from}`)).not.toContain(soon.id);
    const rows = (await get(`/scheduled-actions?entityId=${soon.entityId}`)).body.data;
    expect(rows[0]).toMatchObject({
      entityType: 'Application',
      entityId: soon.entityId,
      attemptCount: 0,
    });
    expect((await get('/scheduled-actions', otherCookie)).status).toBe(403);
  });

  it('bulk hold and cancel apply to everything the filter matches, with a reason', async () => {
    const t = `bulk.${run}`;
    // a type nobody may change: skipped, not failed
    await prisma.scheduledAction.createMany({
      data: [1, 2].map(() => ({
        type: t,
        entityType: 'X',
        entityId: randomUUID(),
        runAt: new Date(Date.now() + 5 * 3600000),
        payload: {},
        idempotencyKey: `b:${run}:${randomUUID()}`,
        status: 'ENQUEUED',
      })),
    });
    const mine = [await action(), await action(), await action({ status: 'ON_HOLD' })];
    const noReason = await post(app, '/api/v1/scheduled-actions/bulk', cookie).send({
      op: 'hold',
      filter: { type },
    });
    expect(noReason.status).toBe(400);
    const own = { type, from: new Date(Date.now() - 1000).toISOString() };
    const held = await post(app, '/api/v1/scheduled-actions/bulk', cookie).send({
      op: 'hold',
      filter: own,
      reason: 'HR is reviewing',
    });
    expect(held.status).toBe(200);
    expect(held.body.data.affected).toBeGreaterThanOrEqual(2);
    const states = await prisma.scheduledAction.findMany({
      where: { id: { in: mine.map((m) => m.id) } },
    });
    expect(states.every((s) => s.status === 'ON_HOLD')).toBe(true);
    const cancelled = await post(app, '/api/v1/scheduled-actions/bulk', cookie).send({
      op: 'cancel',
      filter: own,
      reason: 'Not needed any more',
    });
    expect(cancelled.body.data.affected).toBeGreaterThanOrEqual(3);
    expect(
      (await prisma.scheduledAction.findUniqueOrThrow({ where: { id: mine[0].id } })).status,
    ).toBe('CANCELLED');
    // an unknown type is skipped (nobody holds its permission)
    const odd = await post(app, '/api/v1/scheduled-actions/bulk', cookie).send({
      op: 'hold',
      filter: { type: t },
      reason: 'try it',
    });
    expect(odd.body.data).toMatchObject({ affected: 0, skipped: 2 });
    // people without the right cannot use it
    const denied = await post(app, '/api/v1/scheduled-actions/bulk', otherCookie).send({
      op: 'hold',
      filter: { type },
      reason: 'nope nope',
    });
    expect(denied.body.data.affected).toBe(0);
  });

  it('the delivery log masks phones, names the recipient, and one message opens with its attempts', async () => {
    const n = await prisma.notification.create({
      data: {
        eventKey: 'application.received',
        channel: 'WHATSAPP',
        audience: 'CANDIDATE',
        toAddress: '+8801711482910',
        status: 'FAILED',
        subject: null,
        body: 'Dear Rafi',
        lastError: 'param count mismatch',
        attemptCount: 1,
        dedupeKey: `t:${run}:${randomUUID()}`,
        entityType: 'Application',
        entityId: randomUUID(),
        attempts: {
          create: {
            attemptNo: 1,
            success: false,
            error: 'param count mismatch',
            durationMs: 120,
            response: { code: 132000 },
          },
        },
      },
    });
    const log = await get(
      `/notifications?eventKey=application.received&channel=WHATSAPP&status=FAILED`,
    );
    const row = log.body.data.find((r) => r.id === n.id);
    expect(row.toAddress).toBe('+880••••10');
    expect(JSON.stringify(row)).not.toContain('01711482910');
    const detail = await get(`/notifications/${n.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toMatchObject({
      status: 'FAILED',
      body: 'Dear Rafi',
      toAddress: '+880••••10',
    });
    expect(detail.body.data.attempts).toEqual([
      expect.objectContaining({
        attemptNo: 1,
        success: false,
        error: 'param count mismatch',
        response: { code: 132000 },
      }),
    ]);
    expect((await get(`/notifications/${n.id}`, otherCookie)).status).toBe(403);
    expect((await get(`/notifications/${randomUUID()}`)).status).toBe(404);
  });

  it('the rules matrix says which channels are connected (WhatsApp is off until approved)', async () => {
    const res = await get('/notification-rules');
    expect(res.status).toBe(200);
    expect(res.body.data.channels).toMatchObject({ EMAIL: true, IN_APP: true });
    expect(typeof res.body.data.channels.WHATSAPP).toBe('boolean');
    expect(res.body.data.events.length).toBeGreaterThan(10);
  });
});

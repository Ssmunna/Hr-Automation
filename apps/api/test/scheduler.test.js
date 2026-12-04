import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { makeApp, hasDb, createUser } from './helpers/app.js';
import { fakeQueues } from './helpers/queues.js';
import { clock } from '../src/lib/time.js';
import { PermanentError } from '../src/lib/errors.js';
import { createSchedulerService } from '../src/modules/scheduler/scheduler.service.js';
import { registerActionType, clearActionTypes } from '../src/modules/scheduler/types.js';

const HOUR = 3600 * 1000;
const Q = 'scheduled-actions';

describe.skipIf(!hasDb)('scheduled actions (SA-01 … SA-05)', () => {
  const { prisma, access } = makeApp();
  const queues = fakeQueues();
  const scheduler = createSchedulerService({ prisma, queues });
  const calls = [];
  let ceo, hr;

  const make = async (runInMs, overrides = {}) => {
    const action = await prisma.$transaction((tx) =>
      scheduler.schedule(tx, {
        type: 'test.send',
        entityType: 'Test',
        entityId: randomUUID(),
        runAt: new Date(clock.now().getTime() + runInMs),
        idempotencyKey: `test:${randomUUID()}`,
        ...overrides,
      }),
    );
    await scheduler.enqueue(action);
    return action;
  };
  const status = async (id) =>
    (await prisma.scheduledAction.findUniqueOrThrow({ where: { id } })).status;
  const run = (id, opts) => scheduler.execute(id, opts, {});

  beforeAll(async () => {
    registerActionType('test.send', {
      permission: 'selection.decide',
      handler: async (a) => void calls.push(a.id),
    });
    ceo = { userId: (await createUser(prisma, 'sa-ceo@example.test')).id };
    hr = { userId: (await createUser(prisma, 'sa-hr@example.test')).id };
    for (const [u, key] of [
      [ceo, 'CEO'],
      [hr, 'HR'],
    ]) {
      await prisma.userRole.deleteMany({ where: { userId: u.userId } });
      await prisma.userRole.create({
        data: {
          userId: u.userId,
          roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        },
      });
    }
    await access.invalidateAll();
    ceo.access = await access.load(ceo.userId);
    hr.access = await access.load(hr.userId);
  });
  afterEach(() => {
    clock.reset();
    queues.clear();
    calls.length = 0;
  });
  afterAll(() => {
    clearActionTypes();
    return prisma.$disconnect();
  });

  it('SA-01: executes once at its time, then is DONE and never again', async () => {
    const a = await make(10 * HOUR);
    expect(await status(a.id)).toBe('ENQUEUED');
    const job = queues.jobs.get(`${Q}:${a.id}`);
    expect(job.opts.delay).toBeGreaterThan(9.9 * HOUR);
    expect(await run(a.id)).toBe('skipped'); // too early
    clock.advance(10 * HOUR + 1000);
    expect(await run(a.id)).toBe('done');
    expect(await run(a.id)).toBe('skipped');
    expect(calls).toEqual([a.id]);
    expect(await status(a.id)).toBe('DONE');
  });

  it('schedule() with the same idempotency key returns the existing row', async () => {
    const key = `test:${randomUUID()}`;
    const input = {
      type: 'test.send',
      entityType: 'Test',
      entityId: 'x',
      runAt: new Date(),
      idempotencyKey: key,
    };
    const [one, two] = await prisma.$transaction(async (tx) => [
      await scheduler.schedule(tx, input),
      await scheduler.schedule(tx, input),
    ]);
    expect(two.id).toBe(one.id);
  });

  it('SA-02: a held action does not run; resume runs it (a past time becomes now)', async () => {
    const a = await make(2 * HOUR);
    await scheduler.hold(ceo, a.id, 'waiting for the CEO');
    expect(await status(a.id)).toBe('ON_HOLD');
    expect(queues.jobs.has(`${Q}:${a.id}`)).toBe(false);
    clock.advance(5 * HOUR);
    expect(await run(a.id)).toBe('skipped');
    const resumed = await scheduler.resume(ceo, a.id);
    expect(resumed.runAt.getTime()).toBeGreaterThanOrEqual(clock.now().getTime() - 1000);
    expect(queues.jobs.get(`${Q}:${a.id}`).opts.delay).toBeLessThan(2000);
    expect(await run(a.id)).toBe('done');
    expect(calls).toEqual([a.id]);
  });

  it('SA-03: a cancelled action does not run and the reason is audited', async () => {
    const a = await make(HOUR);
    await scheduler.cancel(ceo, a.id, 'offer withdrawn');
    clock.advance(2 * HOUR);
    expect(await run(a.id)).toBe('skipped');
    expect(calls).toEqual([]);
    const row = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'scheduled_action.cancel', entityId: a.id },
    });
    expect(row.reason).toBe('offer withdrawn');
    await expect(scheduler.resume(ceo, a.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it('SA-04: after Redis is flushed the reconciler re-enqueues and it executes once', async () => {
    const a = await make(HOUR);
    queues.clear(); // Redis lost everything
    clock.advance(HOUR + 3 * 60 * 1000);
    await scheduler.reconcile();
    expect(queues.jobs.has(`${Q}:${a.id}`)).toBe(true);
    expect(await run(a.id)).toBe('done');
    await scheduler.reconcile();
    expect(await run(a.id)).toBe('skipped');
    expect(calls).toEqual([a.id]);
  });

  it('reconcile also picks up PENDING rows scheduled while Redis was down', async () => {
    const a = await prisma.$transaction((tx) =>
      scheduler.schedule(tx, {
        type: 'test.send',
        entityType: 'Test',
        entityId: 'p',
        runAt: new Date(clock.now().getTime() + HOUR),
        idempotencyKey: `test:${randomUUID()}`,
      }),
    );
    expect(a.status).toBe('PENDING');
    await scheduler.reconcile();
    expect(await status(a.id)).toBe('ENQUEUED');
    expect(queues.jobs.has(`${Q}:${a.id}`)).toBe(true);
  });

  it('SA-05: a row stuck in RUNNING for 15 minutes is recovered and the effect happens once', async () => {
    const a = await make(0);
    await prisma.scheduledAction.update({ where: { id: a.id }, data: { status: 'RUNNING' } }); // worker died mid-run
    queues.clear();
    clock.advance(16 * 60 * 1000);
    await scheduler.reconcile();
    expect(queues.jobs.has(`${Q}:${a.id}`)).toBe(true);
    expect(await run(a.id)).toBe('done');
    expect(calls).toEqual([a.id]);
  });

  it('a retryable error re-enqueues and rethrows; attempts exhausted → FAILED with an admin event', async () => {
    let n = 0;
    registerActionType('test.flaky', {
      permission: 'selection.decide',
      handler: async () => {
        n += 1;
        throw new Error('smtp down');
      },
    });
    const a = await make(0, { type: 'test.flaky' });
    await expect(run(a.id, { attemptsMade: 0, attempts: 2 })).rejects.toThrow('smtp down');
    expect(await status(a.id)).toBe('ENQUEUED');
    expect(await run(a.id, { attemptsMade: 1, attempts: 2 })).toBe('failed');
    expect(await status(a.id)).toBe('FAILED');
    expect(n).toBe(2);
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'scheduled_action.failed', entityId: a.id },
      }),
    ).toBe(1);
  });

  it('a PermanentError fails at once; an unknown type is permanent too', async () => {
    registerActionType('test.permanent', {
      permission: 'selection.decide',
      handler: async () => {
        throw new PermanentError('invalid recipient');
      },
    });
    const a = await make(0, { type: 'test.permanent' });
    expect(await run(a.id)).toBe('failed');
    const b = await make(0, { type: 'test.unknown' });
    expect(await run(b.id)).toBe('failed');
    expect(
      (await prisma.scheduledAction.findUniqueOrThrow({ where: { id: b.id } })).lastError,
    ).toMatch(/No handler/);
  });

  it('run-now moves the time to now; only a holder of the type permission may change an action', async () => {
    const a = await make(5 * HOUR);
    await expect(scheduler.hold(hr, a.id, 'trying')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await scheduler.runNow(ceo, a.id);
    expect(await run(a.id)).toBe('done');
    await expect(scheduler.hold(ceo, a.id, 'too late')).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
  });
});

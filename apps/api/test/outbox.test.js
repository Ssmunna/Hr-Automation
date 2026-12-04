import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { makeApp, hasDb } from './helpers/app.js';
import { fakeQueues } from './helpers/queues.js';
import { createOutboxService } from '../src/modules/outbox/outbox.service.js';
import { emit } from '../src/lib/outbox.js';

describe.skipIf(!hasDb)('outbox relay', () => {
  const { prisma } = makeApp();
  const queues = fakeQueues();
  const outbox = createOutboxService({ prisma, queues });
  beforeEach(async () => {
    queues.clear();
    await prisma.outboxEvent.updateMany({
      where: { dispatchedAt: null },
      data: { dispatchedAt: new Date() },
    });
  });
  afterAll(() => prisma.$disconnect());

  const emitOne = () =>
    prisma.$transaction((tx) =>
      emit(tx, 'test.event', { entityType: 'Test', entityId: randomUUID() }, { a: 1 }),
    );

  it('queues each pending row once (jobId = outbox id) and marks it dispatched', async () => {
    const row = await emitOne();
    expect(await outbox.relay()).toBe(1);
    const job = queues.jobs.get(`notifications:outbox-${row.id}`);
    expect(job).toMatchObject({ name: 'dispatch', data: { outboxId: String(row.id) } });
    expect(
      (await prisma.outboxEvent.findUniqueOrThrow({ where: { id: row.id } })).dispatchedAt,
    ).not.toBeNull();
    expect(await outbox.relay()).toBe(0);
    expect(queues.jobs.size).toBe(1);
  });

  it('keeps the row pending and counts an attempt when the queue is unavailable', async () => {
    const row = await emitOne();
    const broken = createOutboxService({
      prisma,
      queues: {
        add: async () => {
          throw new Error('redis down');
        },
      },
    });
    await broken.relay();
    const after = await prisma.outboxEvent.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.dispatchedAt).toBeNull();
    expect(after.attempts).toBe(1);
    expect(after.lastError).toBe('redis down');
    await outbox.relay();
    expect(queues.jobs.has(`notifications:outbox-${row.id}`)).toBe(true);
  });

  it('two relays at once never hand the same row out twice', async () => {
    await emitOne();
    await Promise.all([outbox.relay(), outbox.relay()]);
    expect(queues.jobs.size).toBe(1);
  });

  it('prunes dispatched rows older than 30 days', async () => {
    const row = await emitOne();
    await outbox.relay();
    expect(await outbox.prune(new Date(Date.now() + 31 * 24 * 3600 * 1000))).toBeGreaterThan(0);
    expect(await prisma.outboxEvent.findUnique({ where: { id: row.id } })).toBeNull();
  });
});

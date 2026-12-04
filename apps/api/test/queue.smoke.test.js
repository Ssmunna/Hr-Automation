import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Queue, Worker } from 'bullmq';
import { bullConnection, createQueues } from '../src/queue/queues.js';
import { collectProcessors } from '../src/queue/registry.js';
import { upsertSchedules } from '../src/queue/schedules.js';
import { PrismaClient } from '@prisma/client';

// Needs a real Redis (REDIS_URL); skipped locally when none is configured.
describe.skipIf(!process.env.REDIS_URL)('BullMQ wiring (real Redis)', () => {
  const connection = bullConnection(process.env.REDIS_URL);
  const queues = createQueues(connection);
  afterAll(async () => {
    await queues.close();
    connection.disconnect();
  });

  it('adapter: add with delay, exists, remove', async () => {
    const jobId = `smoke-${randomUUID()}`;
    await queues.add('scheduled-actions', 'execute', { id: jobId }, { jobId, delay: 60_000 });
    expect(await queues.exists('scheduled-actions', jobId)).toBe(true);
    expect(await queues.remove('scheduled-actions', jobId)).toBe(true);
    expect(await queues.exists('scheduled-actions', jobId)).toBe(false);
  });

  it('a worker processes a job and a repeated jobId collapses to one job', async () => {
    const name = `smoke-${randomUUID()}`;
    const queue = new Queue(name, { connection });
    const seen = [];
    const worker = new Worker(name, async (job) => void seen.push(job.data.n), {
      connection: bullConnection(process.env.REDIS_URL),
    });
    await queue.add('x', { n: 1 }, { jobId: 'same' });
    await queue.add('x', { n: 2 }, { jobId: 'same' });
    await new Promise((r) => setTimeout(r, 800));
    expect(seen).toEqual([1]);
    await worker.close();
    await queue.obliterate({ force: true });
    await queue.close();
  });

  it('registry covers every queue name used by the schedules', () => {
    const map = collectProcessors({ prisma: {}, queues: {} });
    expect([...map.keys()].sort()).toEqual([
      'documents',
      'maintenance',
      'notifications',
      'outbox',
      'reminders',
      'scheduled-actions',
    ]);
    expect(Object.keys(map.get('reminders')).sort()).toEqual([
      'digest',
      'interview.booking_reminders',
      'interview.complete_sweep',
      'interview.expire_invitations',
      'interview.upcoming',
    ]);
    expect(Object.keys(map.get('maintenance')).sort()).toEqual([
      'candidates.anonymize',
      'circulars.close_expired',
      'idempotency.cleanup',
      'outbox.prune',
      'sessions.cleanup',
      'tokens.cleanup',
    ]);
  });

  it.skipIf(!process.env.DATABASE_URL)(
    'schedules are created idempotently from settings',
    async () => {
      const prisma = new PrismaClient();
      await upsertSchedules({ queues, prisma });
      await upsertSchedules({ queues, prisma });
      const schedulers = await queues.raw.get('reminders').getJobSchedulers();
      const digest = schedulers.find((s) => s.key === 'reminders-digest');
      expect(digest.pattern).toBe('0 10 * * *');
      expect(digest.tz).toBe('Asia/Dhaka');
      expect(schedulers.filter((s) => s.key === 'reminders-digest')).toHaveLength(1);
      for (const q of queues.raw.values())
        for (const sch of await q.getJobSchedulers()) await q.removeJobScheduler(sch.key);
      await prisma.$disconnect();
    },
  );
});

import { Queue } from 'bullmq';
import Redis from 'ioredis';

const DAY = 24 * 3600;

/** name → { concurrency, attempts, backoff (ms), limiter }. See docs/plan/.../09-queues-scheduler.md §2. */
export const QUEUES = {
  outbox: { concurrency: 1, attempts: 3, backoff: { type: 'fixed', delay: 5_000 } },
  notifications: { concurrency: 10, attempts: 5, backoff: { type: 'exponential', delay: 60_000 } },
  'scheduled-actions': {
    concurrency: 5,
    attempts: 5,
    backoff: { type: 'exponential', delay: 120_000 },
  },
  reminders: { concurrency: 2, attempts: 3, backoff: { type: 'exponential', delay: 300_000 } },
  integrations: { concurrency: 2, attempts: 3, backoff: { type: 'exponential', delay: 300_000 } },
  documents: { concurrency: 2, attempts: 3, backoff: { type: 'exponential', delay: 60_000 } },
  payroll: { concurrency: 1, attempts: 1 },
  maintenance: { concurrency: 1, attempts: 3, backoff: { type: 'fixed', delay: 60_000 } },
};

/**
 * How long finished jobs stay in Redis. Always an age AND a count: a job that repeats (the outbox relay runs every
 * 2 seconds, 43,000 times a day) would otherwise pile up for the whole age and fill Redis. The database is the record
 * of what was sent or done; these are only for looking at recent runs.
 */
export const RETENTION = {
  outbox: { age: 3600, count: 200 },
  default: { age: DAY, count: 2000 },
  failed: { age: 30 * DAY, count: 5000 },
};

export const defaultJobOptions = (name) => ({
  attempts: QUEUES[name].attempts,
  backoff: QUEUES[name].backoff,
  removeOnComplete: RETENTION[name] ?? RETENTION.default,
  removeOnFail: RETENTION.failed,
});

/** BullMQ needs a connection with maxRetriesPerRequest: null. */
export const bullConnection = (url) => new Redis(url, { maxRetriesPerRequest: null });

/**
 * The small interface services depend on, so tests can swap in a fake:
 *   add(queue, jobName, data, { jobId, delay }), remove(queue, jobId) → boolean, exists(queue, jobId) → boolean
 */
export function createQueues(connection) {
  const queues = new Map(
    Object.keys(QUEUES).map((n) => [
      n,
      new Queue(n, { connection, defaultJobOptions: defaultJobOptions(n) }),
    ]),
  );
  return {
    raw: queues,
    add: (queue, jobName, data, opts = {}) => queues.get(queue).add(jobName, data, opts),
    async remove(queue, jobId) {
      const job = await queues.get(queue).getJob(jobId);
      if (!job) return false;
      await job.remove().catch(() => {}); // an active job cannot be removed; the claim guards it
      return true;
    },
    async exists(queue, jobId) {
      return Boolean(await queues.get(queue).getJob(jobId));
    },
    close: () => Promise.all([...queues.values()].map((q) => q.close())),
  };
}

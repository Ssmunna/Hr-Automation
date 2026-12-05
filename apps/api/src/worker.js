import { Worker } from 'bullmq';
import './events.js';
import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createPrisma } from './lib/prisma.js';
import { createRedis } from './lib/redis.js';
import { createChannels } from './modules/notifications/channels/index.js';
import { cryptoFromEnv } from './lib/crypto.js';
import { createRuntimeConfig } from './lib/runtimeConfig.js';
import { createStorage } from './lib/storage.js';
import { bullConnection, createQueues, QUEUES } from './queue/queues.js';
import { collectProcessors } from './queue/registry.js';
import { upsertSchedules } from './queue/schedules.js';

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL });
const prisma = createPrisma();
const queues = createQueues(bullConnection(env.REDIS_URL));
const crypto = cryptoFromEnv(env);
const runtimeConfig = createRuntimeConfig({ prisma, crypto, env });
const deps = {
  env,
  logger,
  crypto,
  runtimeConfig,
  prisma,
  queues,
  channels: createChannels(runtimeConfig, logger),
  redis: createRedis(env.REDIS_URL),
  storage: createStorage({
    endpoint: env.MINIO_ENDPOINT,
    accessKey: env.MINIO_ACCESS_KEY,
    secretKey: env.MINIO_SECRET_KEY,
    bucket: env.MINIO_BUCKET,
  }),
};

const workers = [];
for (const [queue, processors] of collectProcessors(deps)) {
  const worker = new Worker(
    queue,
    async (job) => {
      const run = processors[job.name];
      if (!run) throw new Error(`No processor for ${queue}:${job.name}`);
      return run(job);
    },
    { connection: bullConnection(env.REDIS_URL), concurrency: QUEUES[queue].concurrency },
  );
  worker.on('failed', (job, err) =>
    logger.error({ queue, job: job?.name, jobId: job?.id, err }, 'job failed'),
  );
  workers.push(worker);
}

// Two processes registering at the same moment (a restart overlapping the old worker's heal) can collide.
for (let attempt = 1; ; attempt++) {
  try {
    await upsertSchedules(deps);
    break;
  } catch (err) {
    if (attempt >= 5) throw err;
    await new Promise((r) => setTimeout(r, 300 * attempt));
  }
}
// Self-heal: if the repeating jobs ever go missing from Redis (flush, a crash between runs), put them back.
// Without the relay no outbox event, and so no email, ever leaves the system. upsert is idempotent.
const healTimer = setInterval(() => {
  upsertSchedules(deps).catch((err) => logger.error({ err: err.message }, 'schedule heal failed'));
}, 30_000);
healTimer.unref();
logger.info({ queues: workers.map((w) => w.name) }, 'saf-worker started');

// PM2 sends SIGTERM on reload: finish active jobs (graceful timeout 30 s), then exit.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    await Promise.all(workers.map((w) => w.close()));
    await queues.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}

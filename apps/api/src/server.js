import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createPrisma } from './lib/prisma.js';
import { createRedis } from './lib/redis.js';
import { createChannels } from './modules/notifications/channels/index.js';
import { cryptoFromEnv } from './lib/crypto.js';
import { createRuntimeConfig } from './lib/runtimeConfig.js';
import { createStorage } from './lib/storage.js';
import { bullConnection, createQueues } from './queue/queues.js';
import { buildApp } from './app.js';

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL });
const crypto = cryptoFromEnv(env);
const prisma = createPrisma();
const runtimeConfig = createRuntimeConfig({ prisma, crypto, env });
const app = buildApp({
  env,
  logger,
  crypto,
  runtimeConfig,
  channels: createChannels(runtimeConfig, logger),
  webIndexPath: env.WEB_INDEX_HTML,
  prisma,
  queues: createQueues(bullConnection(env.REDIS_URL)),
  redis: createRedis(env.REDIS_URL),
  storage: createStorage({
    endpoint: env.MINIO_ENDPOINT,
    accessKey: env.MINIO_ACCESS_KEY,
    secretKey: env.MINIO_SECRET_KEY,
    bucket: env.MINIO_BUCKET,
  }),
});

app.listen(env.PORT, '127.0.0.1', () => logger.info(`saf-api listening on 127.0.0.1:${env.PORT}`));

/**
 * The server the browser tests talk to (H-23). It is the real application (routes, services, queue processors) with the
 * outside world replaced:
 *   - email and Telegram go to an in-memory recorder you can read at /__test/mail and /__test/telegram;
 *   - files live in memory (no MinIO);
 *   - the clock is the application's own `clock`, moved with /__test/clock, so "49 hours later" takes no time;
 *   - queues run in this process: /__test/drain runs everything that is due at the fake time, with the real processors.
 * None of this is loaded by the production server; nothing here can be reached in production.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import { loadEnv } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { createPrisma } from '../src/lib/prisma.js';
import { createRedis } from '../src/lib/redis.js';
import { cryptoFromEnv } from '../src/lib/crypto.js';
import { createMemoryStorage } from '../src/lib/storage.js';
import { hashPassword } from '../src/lib/password.js';
import { clock } from '../src/lib/time.js';
import { QUEUES } from '../src/queue/queues.js';
import { collectProcessors } from '../src/queue/registry.js';
import '../src/events.js';
import { buildApp } from '../src/app.js';

const PORT = Number(process.env.E2E_PORT ?? 4010);
const env = loadEnv({
  NODE_ENV: 'development', // plain-http cookies
  PORT: String(PORT),
  APP_URL: `http://127.0.0.1:${PORT}`,
  LOG_LEVEL: 'silent',
  DATABASE_URL: process.env.DATABASE_URL,
  REDIS_URL: process.env.E2E_REDIS_URL ?? 'redis://127.0.0.1:6379/1',
  MINIO_ENDPOINT: 'http://127.0.0.1:9',
  MINIO_ACCESS_KEY: 'x',
  MINIO_SECRET_KEY: 'x',
  MINIO_BUCKET: 'e2e-bucket',
  MAIL_TRANSPORT: 'console',
  TELEGRAM_BOT_TOKEN: 'e2e-token',
  TELEGRAM_BOT_USERNAME: 'saf_e2e_bot',
  TELEGRAM_WEBHOOK_SECRET: 'e2e-telegram-secret-1234',
  SAF_ENC_KEYS: `k1:${randomBytes(32).toString('base64')}`,
  SAF_ENC_ACTIVE_KID: 'k1',
  SAF_BLIND_INDEX_KEY: 'e2e-blind-index-key-0123456789abcdef',
  SESSION_SECRET: 'e2e-session-secret-0123456789abcdefghij',
});
const logger = createLogger({ level: 'silent' });
const prisma = createPrisma();
const redis = createRedis(env.REDIS_URL);
const storage = createMemoryStorage('e2e-bucket');

// ---- recorders ------------------------------------------------------------------------------------------------
const mail = [];
const telegram = [];
const channels = {
  EMAIL: {
    async send(m) {
      mail.push({
        at: clock.now().toISOString(),
        to: m.to,
        subject: m.subject,
        html: m.html,
        text: m.text,
        attachments: (m.attachments ?? []).map((a) => ({
          filename: a.filename,
          contentType: a.contentType,
          content: String(a.content),
        })),
      });
      return { providerMessageId: `mail-${mail.length}` };
    },
  },
  TELEGRAM: {
    async send(m) {
      telegram.push({ at: clock.now().toISOString(), ...m });
      return { providerMessageId: `tg-${telegram.length}` };
    },
  },
  WHATSAPP: {
    async send() {
      return { providerMessageId: 'wa-0' };
    },
  },
};

// ---- queues that run in this process, on the fake clock ----------------------------------------------------------
const jobs = new Map(); // `${queue}:${jobId}` → { queue, name, data, runAt, id }
let seq = 0;
const queues = {
  raw: new Map(),
  async add(queue, name, data, opts = {}) {
    const id = opts.jobId ?? `auto-${++seq}`;
    const key = `${queue}:${id}`;
    if (jobs.has(key)) return;
    jobs.set(key, { queue, name, data, id, runAt: clock.now().getTime() + (opts.delay ?? 0) });
  },
  async remove(queue, id) {
    return jobs.delete(`${queue}:${id}`);
  },
  async exists(queue, id) {
    return jobs.has(`${queue}:${id}`);
  },
};
const deps = { env, logger, prisma, redis, storage, crypto: cryptoFromEnv(env), channels, queues };
const processors = collectProcessors(deps);
const run = (queue, name, data = {}, id = `run-${++seq}`) =>
  processors.get(queue)[name]({
    data,
    name,
    id,
    attemptsMade: 0,
    opts: { attempts: QUEUES[queue].attempts },
  });

/** Everything that is due at the fake time, until nothing is left. Calls queue up one behind the other. */
let turn = Promise.resolve();
const drain = () => (turn = turn.then(drainOnce, drainOnce));
async function drainOnce() {
  let ran = 0;
  for (let round = 0; round < 60; round++) {
    const relayed = await run('outbox', 'relay');
    await run('scheduled-actions', 'reconcile');
    await run('notifications', 'reconcile');
    const due = [...jobs.entries()].filter(([, j]) => j.runAt <= clock.now().getTime());
    for (const [key, j] of due) {
      jobs.delete(key);
      if (process.env.E2E_TRACE)
        console.log(`[e2e] run ${j.queue}:${j.name} ${JSON.stringify(j.data)}`);
      try {
        await run(j.queue, j.name, j.data, j.id);
      } catch (e) {
        console.error(`[e2e] job ${j.queue}:${j.name} failed:`, e.message);
      }
      ran += 1;
    }
    if (process.env.E2E_TRACE)
      console.log(
        `[e2e] round ${round}: relayed=${relayed} due=${due.length} pending=${jobs.size}`,
      );
    if (!relayed && !due.length) break;
  }
  return ran;
}

// ---- demo data ------------------------------------------------------------------------------------------------
export const PASSWORD = 'correct horse battery';
const DEMO = [
  ['hr', 'Safwana Rahman', 'HR', null],
  ['ceo', 'Chief Executive', 'CEO', null],
  ['karim', 'Karim Hasan', 'SUPERVISOR', 'ENG'],
  ['mktsup', 'Mou Sultana', 'SUPERVISOR', 'MKT'],
  ['nusrat', 'Nusrat Jahan', 'CV_SORTER', 'ENG'],
  ['riad', 'Riad Hossain', 'INTERVIEWER', 'ENG'],
  ['shahed', 'Shahed Karim', 'INTERVIEWER', 'ENG'],
  ['imtiaz', 'Imtiaz Ahmed', 'TECH_REVIEWER', null],
  ['delegate', 'Deputy Officer', 'SUPERVISOR', 'ENG'],
];
// Reference data the seed script writes; everything else is test data and is emptied before each run.
const KEEP = new Set([
  '_prisma_migrations',
  'permissions',
  'roles',
  'role_permissions',
  'settings',
  'holidays',
  'notification_events',
  'notification_rules',
  'message_templates',
  'message_template_versions',
  'form_definitions',
  'form_versions',
  'form_fields',
  'departments',
  'office_locations',
  'users',
  'user_roles',
  'integration_credentials',
]);
async function resetData() {
  const rows = await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const tables = rows.map((r) => r.tablename).filter((t) => !KEEP.has(t));
  if (tables.length)
    await prisma.$executeRawUnsafe(
      `TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
  jobs.clear();
  mail.length = 0;
  telegram.length = 0;
}

async function seedDemo() {
  await resetData();
  const dept = {};
  for (const [code, name] of [
    ['ENG', 'Engineering'],
    ['MKT', 'Marketing'],
  ])
    dept[code] = await prisma.department.upsert({
      where: { code },
      update: {},
      create: { code, name },
    });
  if (!(await prisma.officeLocation.findFirst({ where: { deletedAt: null } })))
    await prisma.officeLocation.create({
      data: {
        name: 'Second Source, Dhanmondi',
        address: 'House 12, Road 5, Dhanmondi, Dhaka 1205',
        mapUrl: 'https://maps.example.test/dhanmondi',
        isDefault: true,
      },
    });
  const passwordHash = await hashPassword(PASSWORD);
  const users = {};
  for (const [key, name, role, code] of DEMO) {
    const email = `${key}@e2e.test`;
    const u = await prisma.user.upsert({
      where: { email },
      update: { name, status: 'ACTIVE', passwordHash, failedLoginCount: 0, lockedUntil: null },
      create: { email, name, status: 'ACTIVE', passwordHash },
    });
    await prisma.userRole.deleteMany({ where: { userId: u.id } });
    await prisma.userRole.create({
      data: {
        userId: u.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key: role } })).id,
        departmentId: code ? dept[code].id : null,
      },
    });
    users[key] = { id: u.id, email, name };
  }
  await prisma.approvalDelegation.deleteMany({ where: { delegateId: users.delegate.id } });
  // Telegram counts as connected, so linked staff get messages there
  await prisma.integrationCredential.upsert({
    where: { key: 'telegram' },
    update: { isEnabled: true },
    create: { key: 'telegram', isEnabled: true, configEnc: Buffer.from('e2e') },
  });
  await redis.flushdb();
  return { users, departments: { ENG: dept.ENG.id, MKT: dept.MKT.id } };
}

// ---- the server ------------------------------------------------------------------------------------------------
const root = express();
const test = express.Router();
test.use(express.json());
test.get('/state', (_req, res) =>
  res.json({ now: clock.now().toISOString(), mail: mail.length, jobs: jobs.size }),
);
test.post('/seed', async (_req, res) => res.json(await seedDemo()));
test.post('/limits/reset', async (_req, res) => {
  await redis.flushdb(); // login and public-form limits count real time; the tests move the clock, not the wall
  res.json({ ok: true });
});
test.post('/clock', (req, res) => {
  if (req.body.set) clock.freeze(req.body.set);
  else if (req.body.advanceMs) clock.advance(req.body.advanceMs);
  res.json({ now: clock.now().toISOString() });
});
test.post('/drain', async (_req, res) => res.json({ ran: await drain() }));
test.post('/job', async (req, res) => {
  res.json({ result: (await run(req.body.queue, req.body.name, req.body.data ?? {})) ?? null });
  await drain();
});
test.get('/mail', (req, res) => {
  const { to, subject } = req.query;
  res.json(
    mail
      .filter((m) => (!to || m.to === to) && (!subject || m.subject?.includes(subject)))
      .reverse(),
  );
});
test.post('/mail/reset', (_req, res) => {
  mail.length = 0;
  telegram.length = 0;
  res.json({ ok: true });
});
test.get('/telegram', (_req, res) => res.json([...telegram].reverse()));
root.use('/__test', test);

const dist = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (existsSync(dist)) {
  root.use(express.static(dist, { index: false }));
  // Browser routes (everything that is not an API call) get the web app.
  root.get(/^\/(?!api\/|webhooks\/|__test\/).*/, (_req, res) =>
    res.sendFile(path.join(dist, 'index.html')),
  );
}
root.use(buildApp({ ...deps, webIndexPath: path.join(dist, 'index.html') }));

clock.freeze('2026-12-07T04:00:00Z'); // Monday 10:00 in Dhaka
root.listen(PORT, '127.0.0.1', () => console.log(`saf e2e server on http://127.0.0.1:${PORT}`));

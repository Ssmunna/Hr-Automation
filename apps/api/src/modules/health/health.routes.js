import { Router } from 'express';

async function readBacklog(prisma) {
  try {
    const [oldestOutbox] =
      await prisma.$queryRaw`SELECT EXTRACT(EPOCH FROM now() - min(created_at))::int AS s FROM outbox_events WHERE dispatched_at IS NULL`;
    const [overdue] =
      await prisma.$queryRaw`SELECT count(*)::int AS n FROM scheduled_actions WHERE status IN ('PENDING','ENQUEUED') AND run_at < now() - interval '5 minutes'`;
    return {
      oldestPendingOutboxSeconds: oldestOutbox?.s ?? 0,
      overdueScheduledActions: overdue?.n ?? 0,
    };
  } catch {
    return undefined;
  }
}

export function healthRouter({ prisma, redis, storage, version }) {
  const router = Router();
  const check = async (fn) => {
    try {
      await fn();
      return 'ok';
    } catch {
      return 'down';
    }
  };
  router.get('/health', async (_req, res) => {
    const checks = {
      database: await check(() => prisma.$queryRaw`SELECT 1`),
      redis: await check(() => redis.ping()),
      storage: await check(() => storage.ping()),
    };
    const ok = Object.values(checks).every((v) => v === 'ok');
    // Backlog signals: a growing outbox or overdue actions mean the worker is stuck.
    const backlog = checks.database === 'ok' ? await readBacklog(prisma) : undefined;
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', version, checks, backlog });
  });
  return router;
}

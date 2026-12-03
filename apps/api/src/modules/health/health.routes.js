import { Router } from 'express';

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
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', version, checks });
  });
  return router;
}

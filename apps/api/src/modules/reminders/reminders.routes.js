import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';

export function remindersRouter(service) {
  const router = Router();
  router.get('/tasks/mine', requireAuth, async (req, res) =>
    res.json({ data: await service.groupsMine(req.ctx.userId) }),
  );
  router.get('/tasks/mine/count', requireAuth, async (req, res) =>
    res.json({ data: { count: await service.countMine(req.ctx.userId) } }),
  );
  router.get('/tasks/escalated', requireAuth, requirePermission('job.monitor'), async (_req, res) =>
    res.json({ data: await service.escalated() }),
  );
  return router;
}

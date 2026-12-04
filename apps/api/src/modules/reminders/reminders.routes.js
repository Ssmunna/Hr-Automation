import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';

export function remindersRouter(service) {
  const router = Router();
  router.get('/tasks/mine', requireAuth, async (req, res) =>
    res.json({ data: await service.listMine(req.ctx.userId) }),
  );
  return router;
}

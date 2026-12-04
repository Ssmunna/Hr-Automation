import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

export function settingsRouter(service) {
  const router = Router();
  const manage = [requireAuth, requirePermission('setting.manage')];
  router.get('/settings', ...manage, async (_req, res) => res.json({ data: await service.list() }));
  router.patch(
    '/settings/:key',
    ...manage,
    validate({ params: z.object({ key: z.string().max(80) }), body: z.object({ value: z.any() }) }),
    async (req, res) =>
      res.json({ data: await service.set(req.ctx, req.valid.params.key, req.valid.body.value) }),
  );
  return router;
}

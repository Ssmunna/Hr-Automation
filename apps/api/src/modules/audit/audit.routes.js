import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const listQuery = z.object({
  entityType: z.string().max(60).optional(),
  entityId: z.string().max(64).optional(),
  actorId: z.uuid().optional(),
  action: z.string().max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  after: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
});

export function auditRouter(reader) {
  const router = Router();
  const view = [requireAuth, requirePermission('audit.view')];
  router.get('/audit', ...view, validate({ query: listQuery }), async (req, res) =>
    res.json(await reader.list(req.valid.query)),
  );
  router.get(
    '/audit/:id',
    ...view,
    validate({ params: z.object({ id: z.string().regex(/^\d{1,18}$/) }) }),
    async (req, res) => res.json({ data: await reader.detail(req.valid.params.id) }),
  );
  return router;
}

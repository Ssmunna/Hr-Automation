import { Router } from 'express';
import { z } from 'zod';
import { uuidParam } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';

const create = z.object({
  pageKey: z.string().max(60),
  name: z.string().trim().min(1).max(80),
  filters: z.record(z.string(), z.unknown()),
  isDefault: z.boolean().optional(),
});
const update = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
  isDefault: z.boolean().optional(),
});

// Every signed-in user manages their own views; the service only ever touches rows of the caller.
export function savedViewsRouter(service) {
  const router = Router();
  router.get(
    '/saved-views',
    requireAuth,
    validate({ query: z.object({ page: z.string().max(60) }) }),
    async (req, res) =>
      res.json({ data: await service.list(req.ctx.userId, req.valid.query.page) }),
  );
  router.post('/saved-views', requireAuth, validate({ body: create }), async (req, res) =>
    res.status(201).json({ data: await service.create(req.ctx.userId, req.valid.body) }),
  );
  router.patch(
    '/saved-views/:id',
    requireAuth,
    validate({ params: uuidParam, body: update }),
    async (req, res) =>
      res.json({ data: await service.update(req.ctx.userId, req.valid.params.id, req.valid.body) }),
  );
  router.delete(
    '/saved-views/:id',
    requireAuth,
    validate({ params: uuidParam }),
    async (req, res) => {
      await service.remove(req.ctx.userId, req.valid.params.id);
      res.status(204).end();
    },
  );
  return router;
}

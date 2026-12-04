import { Router } from 'express';
import { z } from 'zod';
import { CancelSlot, CreateSlots, SlotsQuery } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';

const idParam = z.object({ id: z.uuid() });

// Who may act is decided in the service: own slots need slot.manage_own, someone else's need HR's slot.manage_any.
export function slotsRouter(service) {
  const router = Router();
  router.get('/slots', requireAuth, validate({ query: SlotsQuery }), async (req, res) =>
    res.json({ data: await service.list(req.ctx, req.valid.query) }),
  );
  router.post('/slots', requireAuth, validate({ body: CreateSlots }), async (req, res) =>
    res.status(201).json({ data: await service.create(req.ctx, req.valid.body) }),
  );
  router.post(
    '/slots/:id/cancel',
    requireAuth,
    validate({ params: idParam, body: CancelSlot }),
    async (req, res) =>
      res.json({ data: await service.cancel(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  return router;
}

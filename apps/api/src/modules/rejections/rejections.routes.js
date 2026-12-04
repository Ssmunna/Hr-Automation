import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const id = z.object({ id: z.uuid() });
const reason = z.object({ reason: z.string().trim().min(5).max(500) });

// Reading is for HR and the CEO (checked in the service); every change needs application.reject.
export function rejectionsRouter(service) {
  const router = Router();
  const hr = [requireAuth, requirePermission('application.reject')];
  router.get(
    '/applications/:id/rejection',
    requireAuth,
    validate({ params: id }),
    async (req, res) => res.json({ data: await service.info(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/applications/:id/reject',
    ...hr,
    validate({ params: id, body: z.object({ stage: z.literal('AFTER_INTERVIEW') }).and(reason) }),
    async (req, res) =>
      res.json({
        data: await service.rejectManually(req.ctx, req.valid.params.id, req.valid.body),
      }),
  );
  router.post(
    '/applications/:id/rejection/hold',
    ...hr,
    validate({ params: id, body: reason }),
    async (req, res) =>
      res.json({ data: await service.hold(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/applications/:id/rejection/resume',
    ...hr,
    validate({ params: id }),
    async (req, res) => res.json({ data: await service.resume(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/applications/:id/rejection/cancel-email',
    ...hr,
    validate({ params: id, body: reason }),
    async (req, res) =>
      res.json({ data: await service.cancelEmail(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/applications/:id/reopen',
    ...hr,
    validate({ params: id, body: reason }),
    async (req, res) =>
      res.json({ data: await service.reopen(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  return router;
}

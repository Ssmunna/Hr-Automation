import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { idempotent } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';

const id = z.object({ id: z.uuid() });

// Reading is decided in the service (approvers, viewers, assigned sorters); deciding needs shortlist.approve, also by delegation.
export function shortlistsRouter(service, deps) {
  const router = Router();
  router.get('/circulars/:id/shortlists', requireAuth, validate({ params: id }), async (req, res) =>
    res.json({ data: await service.listForCircular(req.ctx, req.valid.params.id) }),
  );
  router.get('/shortlists/:id', requireAuth, validate({ params: id }), async (req, res) =>
    res.json({ data: await service.detail(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/shortlists/:id/approve',
    requireAuth,
    requirePermission('shortlist.approve'),
    idempotent(deps),
    validate({ params: id, body: z.object({ version: z.number().int().positive().optional() }) }),
    async (req, res) =>
      res.json({ data: await service.approve(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/shortlists/:id/return',
    requireAuth,
    requirePermission('shortlist.approve'),
    validate({ params: id, body: z.object({ comment: z.string().trim().min(5).max(1000) }) }),
    async (req, res) =>
      res.json({ data: await service.return(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  return router;
}

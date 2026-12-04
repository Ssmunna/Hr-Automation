import { Router } from 'express';
import { z } from 'zod';
import { uuidParam } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const listQuery = z.object({
  type: z.string().max(60).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: z
    .enum(['PENDING', 'ENQUEUED', 'RUNNING', 'DONE', 'ON_HOLD', 'CANCELLED', 'FAILED'])
    .optional(),
  entityType: z.string().max(60).optional(),
  entityId: z.string().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
const reasonBody = z.object({ reason: z.string().trim().min(3).max(500) });

// Listing needs job.monitor. Changing an action needs the permission its type declares (checked in the service).
export function schedulerRouter(service) {
  const router = Router();
  router.get(
    '/scheduled-actions',
    requireAuth,
    requirePermission('job.monitor'),
    validate({ query: listQuery }),
    async (req, res) => res.json(await service.list(req.valid.query)),
  );
  router.post(
    '/scheduled-actions/:id/hold',
    requireAuth,
    validate({ params: uuidParam, body: reasonBody }),
    async (req, res) =>
      res.json({ data: await service.hold(req.ctx, req.valid.params.id, req.valid.body.reason) }),
  );
  router.post(
    '/scheduled-actions/:id/resume',
    requireAuth,
    validate({ params: uuidParam }),
    async (req, res) => res.json({ data: await service.resume(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/scheduled-actions/:id/cancel',
    requireAuth,
    validate({ params: uuidParam, body: reasonBody }),
    async (req, res) =>
      res.json({ data: await service.cancel(req.ctx, req.valid.params.id, req.valid.body.reason) }),
  );
  router.post(
    '/scheduled-actions/:id/run-now',
    requireAuth,
    validate({ params: uuidParam }),
    async (req, res) => res.json({ data: await service.runNow(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/scheduled-actions/bulk',
    requireAuth,
    validate({
      body: z.object({
        op: z.enum(['hold', 'cancel']),
        filter: z.object({
          type: z.string().max(60).optional(),
          status: z.enum(['PENDING', 'ENQUEUED', 'ON_HOLD']).optional(),
          from: z.coerce.date().optional(),
          to: z.coerce.date().optional(),
        }),
        reason: z.string().trim().min(3).max(500),
      }),
    }),
    async (req, res) => res.json({ data: await service.bulk(req.ctx, req.valid.body) }),
  );
  return router;
}

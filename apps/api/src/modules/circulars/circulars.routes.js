import { Router } from 'express';
import {
  circularApproveSchema,
  circularCloseSchema,
  circularCreateSchema,
  circularListQuery,
  circularReopenSchema,
  circularReturnSchema,
  circularUpdateSchema,
  shareChannelQuery,
  uuidParam,
} from '@saf/schemas';
import { z } from 'zod';
import { createAssignmentsService } from './assignments.service.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requireScopedPermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import { idempotent } from '../../middleware/idempotency.js';

export function circularsRouter(service, deps) {
  const router = Router();
  const view = [requireAuth, requireScopedPermission('circular.view')];
  const id = { params: uuidParam };

  router.get(
    '/circulars/form',
    requireAuth,
    requireScopedPermission('circular.create'),
    async (_req, res) => res.json({ data: await service.formForCreate() }),
  );
  router.get('/circulars', ...view, validate({ query: circularListQuery }), async (req, res) =>
    res.json(await service.list(req.ctx, req.valid.query)),
  );
  router.post(
    '/circulars',
    requireAuth,
    requireScopedPermission('circular.create'),
    validate({ body: circularCreateSchema }),
    async (req, res) =>
      res.status(201).json({ data: await service.create(req.ctx, req.valid.body) }),
  );
  router.get('/circulars/:id', ...view, validate(id), async (req, res) =>
    res.json({ data: await service.get(req.ctx, req.valid.params.id) }),
  );
  router.patch(
    '/circulars/:id',
    ...view,
    validate({ ...id, body: circularUpdateSchema }),
    async (req, res) =>
      res.json({ data: await service.update(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.put(
    '/circulars/:id/shortlist-auto-approve',
    ...view,
    validate({ ...id, body: z.object({ hours: z.number().int().min(1).max(168).nullable() }) }),
    async (req, res) =>
      res.json({
        data: await service.setShortlistAutoApprove(
          req.ctx,
          req.valid.params.id,
          req.valid.body.hours,
        ),
      }),
  );
  router.delete('/circulars/:id', ...view, validate(id), async (req, res) => {
    await service.remove(req.ctx, req.valid.params.id);
    res.status(204).end();
  });
  router.post('/circulars/:id/submit', ...view, validate(id), async (req, res) =>
    res.json({ data: await service.submit(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/circulars/:id/approve',
    ...view,
    idempotent(deps),
    validate({ ...id, body: circularApproveSchema }),
    async (req, res) =>
      res.json({
        data: await service.approve(req.ctx, req.valid.params.id, req.valid.body.version),
      }),
  );
  router.post(
    '/circulars/:id/return',
    ...view,
    validate({ ...id, body: circularReturnSchema }),
    async (req, res) =>
      res.json({
        data: await service.return(req.ctx, req.valid.params.id, req.valid.body.comment),
      }),
  );
  router.post(
    '/circulars/:id/close',
    ...view,
    validate({ ...id, body: circularCloseSchema }),
    async (req, res) =>
      res.json({ data: await service.close(req.ctx, req.valid.params.id, req.valid.body.reason) }),
  );
  router.post(
    '/circulars/:id/reopen',
    ...view,
    validate({ ...id, body: circularReopenSchema }),
    async (req, res) =>
      res.json({ data: await service.reopen(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.get(
    '/circulars/:id/share-text',
    ...view,
    validate({ ...id, query: shareChannelQuery }),
    async (req, res) =>
      res.json({
        data: await service.shareText(req.ctx, req.valid.params.id, req.valid.query.channel),
      }),
  );
  router.get('/circulars/:id/pipeline', ...view, validate(id), async (req, res) =>
    res.json({ data: await service.pipeline(req.ctx, req.valid.params.id) }),
  );

  const assignments = createAssignmentsService(deps);
  const assignBody = z.object({
    userId: z.uuid(),
    role: z.enum(['CV_SORTER', 'INTERVIEWER', 'TECH_REVIEWER']),
  });
  router.get('/circulars/:id/assignments', ...view, validate(id), async (req, res) =>
    res.json({ data: await assignments.list(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/circulars/:id/assignments',
    ...view,
    validate({ ...id, body: assignBody }),
    async (req, res) =>
      res
        .status(201)
        .json({ data: await assignments.assign(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.delete(
    '/circulars/:id/assignments/:assignmentId',
    ...view,
    validate({ params: z.object({ id: z.uuid(), assignmentId: z.uuid() }) }),
    async (req, res) => {
      await assignments.remove(req.ctx, req.valid.params.id, req.valid.params.assignmentId);
      res.status(204).end();
    },
  );
  return router;
}

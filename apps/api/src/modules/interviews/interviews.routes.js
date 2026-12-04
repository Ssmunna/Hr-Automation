import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission, requireScopedPermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const id = z.object({ id: z.uuid() });
const reason = z.string().trim().min(5).max(500);

// Row-level access (own panel, department, HR/CEO all) is decided in the service.
export function interviewsRouter(service) {
  const router = Router();
  const view = [requireAuth, requireScopedPermission('interview.view')];
  router.get(
    '/interviews',
    ...view,
    validate({
      query: z.object({
        tab: z.enum(['upcoming', 'needs-feedback', 'past']).default('upcoming'),
        circularId: z.uuid().optional(),
        round: z.enum(['FIRST', 'FINAL']).optional(),
        page: z.coerce.number().int().min(1).default(1),
      }),
    }),
    async (req, res) => {
      const out = await service.list(req.ctx, req.valid.query);
      res.json(out);
    },
  );
  router.get('/interviews/:id', ...view, validate({ params: id }), async (req, res) =>
    res.json({ data: await service.detail(req.ctx, req.valid.params.id) }),
  );
  router.get('/interviews/:id/slots', ...view, validate({ params: id }), async (req, res) =>
    res.json({ data: await service.slotsFor(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/interviews/:id/cancel',
    ...view,
    validate({ params: id, body: z.object({ reason }) }),
    async (req, res) =>
      res.json({ data: await service.cancel(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/interviews/:id/reschedule',
    ...view,
    validate({ params: id, body: z.object({ slotId: z.uuid(), reason }) }),
    async (req, res) =>
      res.json({ data: await service.reschedule(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post('/interviews/:id/no-show', ...view, validate({ params: id }), async (req, res) =>
    res.json({ data: await service.noShow(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/interviews/:id/panel',
    ...view,
    validate({ params: id, body: z.object({ userId: z.uuid() }) }),
    async (req, res) =>
      res
        .status(201)
        .json({ data: await service.addPanel(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/applications/:id/reinvite',
    requireAuth,
    requirePermission('slot.manage_any'),
    validate({ params: id, body: z.object({ round: z.enum(['FIRST', 'FINAL']), reason }) }),
    async (req, res) =>
      res
        .status(201)
        .json({ data: await service.reinvite(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  return router;
}

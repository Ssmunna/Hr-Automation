import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission, requireScopedPermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const id = z.object({ id: z.uuid() });
const member = z.object({ id: z.uuid(), userId: z.uuid() });
const reason = z.string().trim().min(5).max(500);

// Who may read or act is decided in the service: panel members for their own feedback, HR for excuse and reopen.
export function feedbackRouter(service) {
  const router = Router();
  const staff = [requireAuth, requireScopedPermission('interview.view')];
  router.get(
    '/interviews/:id/feedback/form',
    requireAuth,
    requireScopedPermission('interview.feedback'),
    validate({ params: id }),
    async (req, res) => res.json({ data: await service.form(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/interviews/:id/feedback',
    requireAuth,
    requireScopedPermission('interview.feedback'),
    validate({
      params: id,
      body: z.object({ versionId: z.uuid(), answers: z.record(z.string(), z.unknown()) }),
    }),
    async (req, res) =>
      res
        .status(201)
        .json({ data: await service.submit(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.get('/interviews/:id/feedback', ...staff, validate({ params: id }), async (req, res) =>
    res.json({ data: await service.list(req.ctx, req.valid.params.id) }),
  );
  router.post(
    '/interviews/:id/panel/:userId/excuse',
    requireAuth,
    requirePermission('slot.manage_any'),
    validate({ params: member, body: z.object({ reason }) }),
    async (req, res) =>
      res.json({
        data: await service.excuse(
          req.ctx,
          req.valid.params.id,
          req.valid.params.userId,
          req.valid.body,
        ),
      }),
  );
  router.post(
    '/interviews/:id/feedback/:userId/reopen',
    requireAuth,
    requirePermission('slot.manage_any'),
    validate({ params: member, body: z.object({ reason }) }),
    async (req, res) => {
      await service.reopen(req.ctx, req.valid.params.id, req.valid.params.userId, req.valid.body);
      res.status(204).end();
    },
  );
  return router;
}

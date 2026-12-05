import { Router } from 'express';
import { z } from 'zod';
import {
  userCreateSchema,
  userListQuery,
  userRoleGrantSchema,
  userRoleParams,
  userUpdateSchema,
  uuidParam,
} from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

/** The caller must have typed the word, so a stray request can never delete a person. */
const deleteBody = z.object({ confirm: z.literal('delete') });
const reasonBody = z.object({ reason: z.string().trim().min(3).max(300).optional() });

export function usersRouter(service) {
  const router = Router();
  const manage = [requireAuth, requirePermission('user.manage')];

  // People picker for the CEO's delegation form: only holders of an approval permission may list names.
  router.get(
    '/directory/users',
    requireAuth,
    requirePermission('payroll.approve'),
    async (req, res) => res.json({ data: await service.directory(req.ctx.userId) }),
  );
  router.get('/users', ...manage, validate({ query: userListQuery }), async (req, res) =>
    res.json(await service.list(req.valid.query)),
  );
  router.post('/users', ...manage, validate({ body: userCreateSchema }), async (req, res) =>
    res.status(201).json({ data: await service.create(req.ctx, req.valid.body) }),
  );
  router.get('/users/:id', ...manage, validate({ params: uuidParam }), async (req, res) =>
    res.json({ data: await service.get(req.valid.params.id) }),
  );
  router.patch(
    '/users/:id',
    ...manage,
    validate({ params: uuidParam, body: userUpdateSchema }),
    async (req, res) =>
      res.json({ data: await service.update(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/users/:id/roles',
    ...manage,
    validate({ params: uuidParam, body: userRoleGrantSchema }),
    async (req, res) =>
      res
        .status(201)
        .json({ data: await service.grantRole(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.delete(
    '/users/:id/roles/:userRoleId',
    ...manage,
    validate({ params: userRoleParams }),
    async (req, res) => {
      await service.revokeRole(req.ctx, req.valid.params.id, req.valid.params.userRoleId);
      res.status(204).end();
    },
  );
  router.post(
    '/users/:id/disable',
    ...manage,
    validate({ params: uuidParam, body: reasonBody }),
    async (req, res) => {
      await service.disable(req.ctx, req.valid.params.id, req.valid.body.reason);
      res.status(204).end();
    },
  );
  router.post(
    '/users/:id/delete',
    ...manage,
    validate({ params: uuidParam, body: deleteBody }),
    async (req, res) => {
      await service.remove(req.ctx, req.valid.params.id);
      res.status(204).end();
    },
  );
  router.post('/users/:id/enable', ...manage, validate({ params: uuidParam }), async (req, res) => {
    await service.enable(req.ctx, req.valid.params.id);
    res.status(204).end();
  });
  router.post(
    '/users/:id/resend-invite',
    ...manage,
    validate({ params: uuidParam }),
    async (req, res) => {
      await service.resendInvite(req.ctx, req.valid.params.id);
      res.status(204).end();
    },
  );
  return router;
}

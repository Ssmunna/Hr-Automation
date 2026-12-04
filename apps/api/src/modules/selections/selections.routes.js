import { Router } from 'express';
import { z } from 'zod';
import { ChoiceBody, FinalBody } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { idempotent } from '../../middleware/idempotency.js';
import { validate } from '../../middleware/validate.js';

const app = z.object({ applicationId: z.uuid() });

// Reading is open to the CEO, delegates and HR (checked in the service); deciding needs selection.decide, also by delegation.
export function selectionsRouter(service, deps) {
  const router = Router();
  router.get(
    '/decisions',
    requireAuth,
    validate({ query: z.object({ kind: z.enum(['choice', 'final']).optional() }) }),
    async (req, res) => res.json({ data: await service.list(req.ctx, req.valid.query) }),
  );
  router.get(
    '/decisions/:applicationId',
    requireAuth,
    validate({ params: app }),
    async (req, res) =>
      res.json({ data: await service.detail(req.ctx, req.valid.params.applicationId) }),
  );
  router.post(
    '/decisions/:applicationId/choice',
    requireAuth,
    requirePermission('selection.decide'),
    idempotent(deps),
    validate({ params: app, body: ChoiceBody }),
    async (req, res) =>
      res.json({
        data: await service.choice(req.ctx, req.valid.params.applicationId, req.valid.body),
      }),
  );
  router.post(
    '/decisions/:applicationId/final',
    requireAuth,
    requirePermission('selection.decide'),
    idempotent(deps),
    validate({ params: app, body: FinalBody }),
    async (req, res) =>
      res.json({
        data: await service.final(req.ctx, req.valid.params.applicationId, req.valid.body),
      }),
  );
  router.get(
    '/circulars/:id/final-invitations',
    requireAuth,
    validate({ params: z.object({ id: z.uuid() }) }),
    async (req, res) =>
      res.json({ data: await service.finalInvitations(req.ctx, req.valid.params.id) }),
  );
  return router;
}

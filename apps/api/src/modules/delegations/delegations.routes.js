import { Router } from 'express';
import { delegationCreateSchema, uuidParam } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';

// Anyone signed in may see delegations they gave or received. Creating one is checked in the
// service: the caller must hold every permission key they hand on (in practice only the CEO).
export function delegationsRouter(service) {
  const router = Router();
  router.get('/delegations', requireAuth, async (req, res) =>
    res.json({ data: await service.listMine(req.ctx) }),
  );
  router.post(
    '/delegations',
    requireAuth,
    validate({ body: delegationCreateSchema }),
    async (req, res) =>
      res.status(201).json({ data: await service.create(req.ctx, req.valid.body) }),
  );
  router.post(
    '/delegations/:id/revoke',
    requireAuth,
    validate({ params: uuidParam }),
    async (req, res) => res.json({ data: await service.revoke(req.ctx, req.valid.params.id) }),
  );
  return router;
}

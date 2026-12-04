import { Router } from 'express';
import { intParam, locationCreateSchema, locationUpdateSchema } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

export function locationsRouter(service) {
  const router = Router();
  // Locations belong to the department-management permission: the same people maintain both.
  const manage = [requireAuth, requirePermission('department.manage')];

  router.get('/office-locations', requireAuth, async (_req, res) =>
    res.json({ data: await service.list() }),
  );
  router.post(
    '/office-locations',
    ...manage,
    validate({ body: locationCreateSchema }),
    async (req, res) =>
      res.status(201).json({ data: await service.create(req.ctx, req.valid.body) }),
  );
  router.patch(
    '/office-locations/:id',
    ...manage,
    validate({ params: intParam, body: locationUpdateSchema }),
    async (req, res) =>
      res.json({ data: await service.update(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.delete(
    '/office-locations/:id',
    ...manage,
    validate({ params: intParam }),
    async (req, res) => {
      await service.remove(req.ctx, req.valid.params.id);
      res.status(204).end();
    },
  );
  return router;
}

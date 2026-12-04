import { Router } from 'express';
import { departmentCreateSchema, departmentUpdateSchema, intParam } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

export function departmentsRouter(service) {
  const router = Router();
  const manage = [requireAuth, requirePermission('department.manage')];

  router.get('/departments', requireAuth, async (_req, res) =>
    res.json({ data: await service.list() }),
  );
  router.post(
    '/departments',
    ...manage,
    validate({ body: departmentCreateSchema }),
    async (req, res) =>
      res.status(201).json({ data: await service.create(req.ctx, req.valid.body) }),
  );
  router.patch(
    '/departments/:id',
    ...manage,
    validate({ params: intParam, body: departmentUpdateSchema }),
    async (req, res) =>
      res.json({ data: await service.update(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.delete('/departments/:id', ...manage, validate({ params: intParam }), async (req, res) => {
    await service.remove(req.ctx, req.valid.params.id);
    res.status(204).end();
  });
  return router;
}

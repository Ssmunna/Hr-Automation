import { Router } from 'express';
import { intParam, rolePermissionsSchema } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

export function rolesRouter(service) {
  const router = Router();
  router.get('/roles', requireAuth, requirePermission('role.manage'), async (_req, res) =>
    res.json({ data: await service.list() }),
  );
  router.put(
    '/roles/:id/permissions',
    requireAuth,
    requirePermission('role.manage'),
    validate({ params: intParam, body: rolePermissionsSchema }),
    async (req, res) =>
      res.json({
        data: await service.setPermissions(
          req.ctx,
          req.valid.params.id,
          req.valid.body.permissionKeys,
        ),
      }),
  );
  return router;
}

import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    'Enter a real date',
  );

export function holidaysRouter(service) {
  const router = Router();
  const manage = [requireAuth, requirePermission('holiday.manage')];
  router.get(
    '/holidays',
    requireAuth,
    validate({
      query: z.object({
        year: z.coerce.number().int().min(2020).max(2100).default(new Date().getFullYear()),
      }),
    }),
    async (req, res) => res.json({ data: await service.list(req.valid.query.year) }),
  );
  router.post(
    '/holidays',
    ...manage,
    validate({ body: z.object({ date: isoDate, name: z.string().trim().min(2).max(120) }) }),
    async (req, res) => res.status(201).json({ data: await service.add(req.ctx, req.valid.body) }),
  );
  router.delete(
    '/holidays/:date',
    ...manage,
    validate({ params: z.object({ date: isoDate }) }),
    async (req, res) => {
      await service.remove(req.ctx, req.valid.params.date);
      res.status(204).end();
    },
  );
  return router;
}

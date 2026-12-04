import { Router } from 'express';
import { z } from 'zod';
import { hit } from '../../lib/rateLimit.js';
import { validate } from '../../middleware/validate.js';

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
});
const slugParam = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(160),
});

export function publicJobsRouter(service, { redis }) {
  const router = Router();
  // Public endpoints: no session, rate limited per IP (120 requests a minute).
  const limit = async (req, _res, next) => {
    try {
      await hit(redis, `public:${req.ip}`, { limit: 120, windowSec: 60 });
      next();
    } catch (e) {
      next(e);
    }
  };
  router.get('/public/company', limit, async (_req, res) =>
    res.json({ data: await service.company() }),
  );
  router.get('/public/jobs', limit, validate({ query: listQuery }), async (req, res) =>
    res.json({ data: await service.list(req.valid.query) }),
  );
  router.get('/public/jobs/:slug', limit, validate({ params: slugParam }), async (req, res) =>
    res.json({ data: await service.get(req.valid.params.slug) }),
  );
  return router;
}

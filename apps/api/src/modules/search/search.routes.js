import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';

export function searchRouter(service) {
  const router = Router();
  router.get(
    '/search',
    requireAuth,
    validate({ query: z.object({ q: z.string().trim().min(2).max(100) }) }),
    async (req, res) => res.json({ data: await service.search(req.ctx, req.valid.query.q) }),
  );
  return router;
}

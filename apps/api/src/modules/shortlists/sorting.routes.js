import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';

const circularParam = z.object({ id: z.uuid() });
const appParams = z.object({ id: z.uuid(), applicationId: z.uuid() });
const markBody = z.object({
  decision: z.enum(['SHORTLIST', 'NOT_SHORTLIST', 'HOLD']),
  note: z.string().trim().max(1000).optional(),
});
const pageQuery = z.object({ page: z.coerce.number().int().min(1).default(1) });

// Who may sort is decided in the service (HR, or an assigned CV sorter); everyone else gets 404.
export function sortingRouter(service) {
  const router = Router();
  router.get(
    '/circulars/:id/sorting',
    requireAuth,
    validate({ params: circularParam, query: pageQuery }),
    async (req, res) =>
      res.json({
        data: await service.overview(req.ctx, req.valid.params.id, req.valid.query.page),
      }),
  );
  router.get(
    '/circulars/:id/sorting/:applicationId',
    requireAuth,
    validate({ params: appParams }),
    async (req, res) =>
      res.json({
        data: await service.detail(req.ctx, req.valid.params.id, req.valid.params.applicationId),
      }),
  );
  router.put(
    '/circulars/:id/sorting/:applicationId',
    requireAuth,
    validate({ params: appParams, body: markBody }),
    async (req, res) =>
      res.json({
        data: await service.mark(
          req.ctx,
          req.valid.params.id,
          req.valid.params.applicationId,
          req.valid.body,
        ),
      }),
  );
  router.delete(
    '/circulars/:id/sorting/:applicationId',
    requireAuth,
    validate({ params: appParams }),
    async (req, res) =>
      res.json({
        data: await service.unmark(req.ctx, req.valid.params.id, req.valid.params.applicationId),
      }),
  );
  router.post(
    '/circulars/:id/shortlists/submit',
    requireAuth,
    validate({ params: circularParam }),
    async (req, res) => res.json({ data: await service.submit(req.ctx, req.valid.params.id) }),
  );
  return router;
}

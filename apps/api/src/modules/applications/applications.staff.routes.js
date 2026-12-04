import { Router } from 'express';
import { z } from 'zod';
import {
  ExportBody,
  HoldBody,
  ListApplicationsQuery,
  OptionalReasonBody,
  ReasonBody,
  uuidParam,
} from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';

const circularQuery = z.object({ circularId: z.uuid() });
const messageParams = z.object({ id: z.uuid(), notificationId: z.uuid() });

// Visibility is decided in the service from the person's roles and assignments, so these routes only need a session.
export function applicationsStaffRouter(service) {
  const router = Router();
  const id = { params: uuidParam };
  router.get('/applications/tree', requireAuth, async (req, res) =>
    res.json({ data: await service.tree(req.ctx) }),
  );
  router.get(
    '/applications/filters',
    requireAuth,
    validate({ query: circularQuery }),
    async (req, res) => res.json({ data: await service.filters(req.valid.query.circularId) }),
  );
  router.get(
    '/applications',
    requireAuth,
    validate({ query: ListApplicationsQuery }),
    async (req, res) => res.json(await service.list(req.ctx, req.valid.query)),
  );
  router.post('/applications/hold', requireAuth, validate({ body: HoldBody }), async (req, res) =>
    res.json({ data: await service.hold(req.ctx, req.valid.body.ids, req.valid.body.reason) }),
  );
  router.post(
    '/applications/export',
    requireAuth,
    validate({ body: ExportBody }),
    async (req, res) =>
      res.status(202).json({ data: await service.requestExport(req.ctx, req.valid.body) }),
  );
  router.get('/applications/:id', requireAuth, validate(id), async (req, res) =>
    res.json({ data: await service.get(req.ctx, req.valid.params.id) }),
  );
  router.get('/applications/:id/history', requireAuth, validate(id), async (req, res) =>
    res.json({ data: await service.history(req.ctx, req.valid.params.id) }),
  );
  router.get('/applications/:id/messages', requireAuth, validate(id), async (req, res) =>
    res.json({ data: await service.messages(req.ctx, req.valid.params.id) }),
  );
  router.get(
    '/applications/:id/messages/:notificationId',
    requireAuth,
    validate({ params: messageParams }),
    async (req, res) =>
      res.json({
        data: await service.message(req.ctx, req.valid.params.id, req.valid.params.notificationId),
      }),
  );
  router.post(
    '/applications/:id/nid/reveal',
    requireAuth,
    validate({ ...id, body: ReasonBody }),
    async (req, res) =>
      res.json({
        data: await service.revealNid(req.ctx, req.valid.params.id, req.valid.body.reason),
      }),
  );
  router.post(
    '/applications/:id/release-hold',
    requireAuth,
    validate({ ...id, body: OptionalReasonBody }),
    async (req, res) =>
      res.json({
        data: await service.releaseHold(req.ctx, req.valid.params.id, req.valid.body.reason),
      }),
  );
  router.post(
    '/applications/:id/withdraw',
    requireAuth,
    validate({ ...id, body: ReasonBody }),
    async (req, res) =>
      res.json({
        data: await service.withdraw(req.ctx, req.valid.params.id, req.valid.body.reason),
      }),
  );
  return router;
}

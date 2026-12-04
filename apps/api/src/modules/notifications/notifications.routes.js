import { Router } from 'express';
import { z } from 'zod';
import { intParam, uuidParam } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const page = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};
const mineQuery = z.object({
  ...page,
  unreadOnly: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
const logQuery = z.object({
  ...page,
  eventKey: z.string().max(80).optional(),
  channel: z.enum(['EMAIL', 'IN_APP', 'WHATSAPP', 'TELEGRAM']).optional(),
  status: z
    .enum(['PENDING', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED', 'CANCELLED'])
    .optional(),
  recipientUserId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
const eventBody = z
  .object({
    isEnabled: z.boolean(),
    respectQuietHours: z.boolean(),
    delayMinMinutes: z
      .number()
      .int()
      .min(0)
      .max(60 * 24 * 14)
      .nullable(),
    delayMaxMinutes: z
      .number()
      .int()
      .min(0)
      .max(60 * 24 * 14)
      .nullable(),
  })
  .partial();

export function notificationsRouter(service, admin) {
  const router = Router();
  const rules = [requireAuth, requirePermission('notification_rule.manage')];
  const monitor = [requireAuth, requirePermission('job.monitor')];

  // Own inbox and bell
  router.get('/notifications/mine', requireAuth, validate({ query: mineQuery }), async (req, res) =>
    res.json(await service.listMine(req.ctx.userId, req.valid.query)),
  );
  router.get('/notifications/unread-count', requireAuth, async (req, res) =>
    res.json({ data: { count: await service.unreadCount(req.ctx.userId) } }),
  );
  router.post('/notifications/read-all', requireAuth, async (req, res) =>
    res.json({ data: { count: await service.markAllRead(req.ctx.userId) } }),
  );
  router.post(
    '/notifications/:id/read',
    requireAuth,
    validate({ params: uuidParam }),
    async (req, res) => {
      await service.markRead(req.ctx.userId, req.valid.params.id);
      res.status(204).end();
    },
  );

  // Rules matrix, event settings, delivery log
  router.get('/notification-rules', ...rules, async (_req, res) =>
    res.json({ data: await admin.matrix() }),
  );
  router.patch(
    '/notification-rules/:id',
    ...rules,
    validate({ params: intParam, body: z.object({ isEnabled: z.boolean() }) }),
    async (req, res) =>
      res.json({
        data: await admin.setRule(req.ctx, req.valid.params.id, req.valid.body.isEnabled),
      }),
  );
  router.patch(
    '/notification-events/:key',
    ...rules,
    validate({ params: z.object({ key: z.string().max(80) }), body: eventBody }),
    async (req, res) =>
      res.json({ data: await admin.setEvent(req.ctx, req.valid.params.key, req.valid.body) }),
  );
  router.get('/notifications', ...monitor, validate({ query: logQuery }), async (req, res) =>
    res.json(await admin.log(req.valid.query)),
  );
  router.get('/notifications/:id', ...monitor, validate({ params: uuidParam }), async (req, res) =>
    res.json({ data: await admin.detail(req.valid.params.id) }),
  );
  router.post(
    '/notifications/:id/resend',
    ...monitor,
    validate({ params: uuidParam }),
    async (req, res) =>
      res.status(201).json({ data: await service.resend(req.ctx, req.valid.params.id) }),
  );
  return router;
}

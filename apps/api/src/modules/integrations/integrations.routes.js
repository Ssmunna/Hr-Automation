import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const keyParam = z.object({ key: z.enum(['email', 'telegram', 'whatsapp']) });
const saveBody = z.object({
  isEnabled: z.boolean().optional(),
  fields: z.record(z.string(), z.union([z.string().max(20000), z.boolean(), z.null()])).default({}),
});
const testBody = z.object({ to: z.email().optional() });

/** `/admin/integrations`: email, telegram and whatsapp settings (permission integration.manage). */
export function integrationsRouter(service) {
  const router = Router();
  const guard = [requireAuth, requirePermission('integration.manage')];
  router.get('/admin/integrations', ...guard, async (_req, res) =>
    res.json({ data: await service.list() }),
  );
  router.put(
    '/admin/integrations/:key',
    ...guard,
    validate({ params: keyParam, body: saveBody }),
    async (req, res) =>
      res.json({ data: await service.save(req.ctx, req.valid.params.key, req.valid.body) }),
  );
  router.post(
    '/admin/integrations/:key/test',
    ...guard,
    validate({ params: keyParam, body: testBody }),
    async (req, res) =>
      res.json({ data: await service.test(req.ctx, req.valid.params.key, req.valid.body) }),
  );
  router.post('/admin/integrations/telegram/webhook', ...guard, async (_req, res) =>
    res.json({ data: await service.registerTelegramWebhook() }),
  );
  return router;
}

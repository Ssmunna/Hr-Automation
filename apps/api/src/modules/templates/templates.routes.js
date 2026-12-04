import { Router } from 'express';
import { z } from 'zod';
import { intParam, uuidParam } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const channel = z.enum(['EMAIL', 'IN_APP', 'WHATSAPP', 'TELEGRAM']);
const body = {
  subject: z.string().max(300).nullish(),
  bodyHtml: z.string().max(100_000).nullish(),
  bodyText: z.string().max(20_000).nullish(),
  waTemplateName: z.string().max(120).nullish(),
  waLanguage: z.string().max(10).nullish(),
  waParams: z.array(z.string()).nullish(),
};
const createSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9._-]{2,119}$/),
  name: z.string().trim().min(2).max(160),
  category: z.enum([
    'RECRUITMENT',
    'INTERVIEW',
    'SELECTION',
    'REJECTION',
    'OFFER',
    'ONBOARDING',
    'ID_CARD',
    'PAYROLL',
    'DISBURSEMENT',
    'SYSTEM',
  ]),
  eventKey: z.string().max(80).nullish(),
  channel,
  locale: z.string().max(10).default('en'),
  departmentId: z.number().int().positive().nullish(),
  designationKey: z.string().max(80).nullish(),
  ...body,
});
const listQuery = z.object({ eventKey: z.string().optional(), channel: channel.optional() });

export function templatesRouter(service) {
  const router = Router();
  const manage = [requireAuth, requirePermission('template.manage')];
  router.get('/templates', ...manage, validate({ query: listQuery }), async (req, res) =>
    res.json({ data: await service.list(req.valid.query) }),
  );
  router.get('/templates/:id', ...manage, validate({ params: intParam }), async (req, res) =>
    res.json({ data: await service.get(req.valid.params.id) }),
  );
  router.post('/templates', ...manage, validate({ body: createSchema }), async (req, res) =>
    res.status(201).json({ data: await service.create(req.ctx, req.valid.body) }),
  );
  router.post(
    '/templates/:id/versions',
    ...manage,
    validate({ params: intParam }),
    async (req, res) =>
      res.status(201).json({ data: await service.newDraft(req.ctx, req.valid.params.id) }),
  );
  router.patch(
    '/template-versions/:id',
    ...manage,
    validate({ params: uuidParam, body: z.object(body) }),
    async (req, res) =>
      res.json({ data: await service.updateDraft(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/template-versions/:id/publish',
    ...manage,
    validate({
      params: uuidParam,
      body: z.object({ changeNote: z.string().trim().min(3).max(500) }),
    }),
    async (req, res) =>
      res.json({
        data: await service.publish(req.ctx, req.valid.params.id, req.valid.body.changeNote),
      }),
  );
  router.post(
    '/template-versions/:id/preview',
    ...manage,
    validate({
      params: uuidParam,
      body: z.object({ sample: z.record(z.string(), z.any()).optional() }),
    }),
    async (req, res) =>
      res.json({ data: await service.preview(req.valid.params.id, req.valid.body.sample) }),
  );
  router.get(
    '/template-versions/:id',
    ...manage,
    validate({ params: uuidParam }),
    async (req, res) => res.json({ data: await service.readVersion(req.valid.params.id) }),
  );
  router.get('/events', ...manage, async (_req, res) => res.json({ data: await service.events() }));
  router.post(
    '/template-versions/:id/validate',
    ...manage,
    validate({ params: uuidParam }),
    async (req, res) => res.json({ data: await service.validate(req.valid.params.id) }),
  );
  router.post(
    '/template-versions/:id/test-send',
    ...manage,
    validate({ params: uuidParam }),
    async (req, res) =>
      res.status(202).json({ data: await service.testSend(req.ctx, req.valid.params.id) }),
  );
  router.patch(
    '/templates/:id',
    ...manage,
    validate({ params: intParam, body: z.object({ isEnabled: z.boolean() }) }),
    async (req, res) =>
      res.json({
        data: await service.setEnabled(req.ctx, req.valid.params.id, req.valid.body.isEnabled),
      }),
  );
  return router;
}

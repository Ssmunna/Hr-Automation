import { Router } from 'express';
import { z } from 'zod';
import { FIELD_TYPES, intParam, uuidParam } from '@saf/schemas';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

const fieldBase = {
  label: z.string().trim().min(1).max(200),
  type: z.enum(FIELD_TYPES),
  required: z.boolean(),
  config: z.record(z.string(), z.any()),
  isSensitive: z.boolean(),
};
const fieldCreate = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/, 'Lower-case letters, digits and underscores'),
    ...fieldBase,
    position: z.number().int().min(1).optional(),
  })
  .partial({ required: true, config: true, isSensitive: true });
const fieldUpdate = z
  .object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,59}$/), ...fieldBase })
  .partial();
const definitionCreate = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_.]{2,79}$/),
  name: z.string().trim().min(2).max(120),
  purpose: z.enum([
    'CIRCULAR',
    'APPLICATION',
    'ENROLLMENT',
    'INTERVIEW_FEEDBACK',
    'TECH_REVIEW',
    'OFFER',
    'CUSTOM',
  ]),
  departmentId: z.number().int().positive().nullish(),
  description: z.string().max(500).nullish(),
});
const changeNote = z.object({ changeNote: z.string().trim().min(3).max(500) });

export function formsRouter(service) {
  const router = Router();
  const manage = [requireAuth, requirePermission('form.manage')];

  router.get('/forms', ...manage, async (_req, res) => res.json({ data: await service.list() }));
  router.post('/forms', ...manage, validate({ body: definitionCreate }), async (req, res) =>
    res.status(201).json({ data: await service.createDefinition(req.ctx, req.valid.body) }),
  );
  router.get('/forms/:id', ...manage, validate({ params: intParam }), async (req, res) =>
    res.json({ data: await service.get(req.valid.params.id) }),
  );
  router.post(
    '/forms/:id/draft',
    ...manage,
    validate({ params: intParam, body: z.object({ fromVersionId: z.uuid().optional() }) }),
    async (req, res) =>
      res.status(201).json({
        data: await service.newDraft(req.ctx, req.valid.params.id, req.valid.body.fromVersionId),
      }),
  );

  router.get('/form-versions/:id', requireAuth, validate({ params: uuidParam }), async (req, res) =>
    res.json({ data: await service.readVersion(req.valid.params.id) }),
  );
  router.get(
    '/form-versions/:id/preflight',
    ...manage,
    validate({ params: uuidParam }),
    async (req, res) => res.json({ data: await service.preflight(req.valid.params.id) }),
  );
  router.post(
    '/form-versions/:id/fields',
    ...manage,
    validate({ params: uuidParam, body: fieldCreate }),
    async (req, res) =>
      res
        .status(201)
        .json({ data: await service.addField(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.post(
    '/form-versions/:id/reorder',
    ...manage,
    validate({ params: uuidParam, body: z.object({ fieldIds: z.array(z.uuid()).min(1) }) }),
    async (req, res) => {
      await service.reorder(req.ctx, req.valid.params.id, req.valid.body.fieldIds);
      res.status(204).end();
    },
  );
  router.post(
    '/form-versions/:id/publish',
    ...manage,
    validate({ params: uuidParam, body: changeNote }),
    async (req, res) =>
      res.json({
        data: await service.publish(req.ctx, req.valid.params.id, req.valid.body.changeNote),
      }),
  );
  router.post(
    '/form-versions/:id/validate',
    ...manage,
    validate({ params: uuidParam, body: z.object({ answers: z.record(z.string(), z.unknown()) }) }),
    async (req, res) =>
      res.json({ data: await service.validateSample(req.valid.params.id, req.valid.body.answers) }),
  );

  router.patch(
    '/form-fields/:id',
    ...manage,
    validate({ params: uuidParam, body: fieldUpdate }),
    async (req, res) =>
      res.json({ data: await service.updateField(req.ctx, req.valid.params.id, req.valid.body) }),
  );
  router.delete(
    '/form-fields/:id',
    ...manage,
    validate({ params: uuidParam }),
    async (req, res) => {
      await service.removeField(req.ctx, req.valid.params.id);
      res.status(204).end();
    },
  );
  return router;
}

import {
  buildSnapshot,
  canonicalJson,
  compileForm,
  diffSnapshots,
  validateSnapshot,
} from '@saf/schemas';
import { createHash } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { audit } from '../audit/audit.service.js';

const hashOf = (snapshot) => createHash('sha256').update(canonicalJson(snapshot)).digest('hex');

export function createFormsService({ prisma }) {
  const getVersion = async (tx, id) => {
    const v = await tx.formVersion.findUnique({
      where: { id },
      include: { fields: { orderBy: { position: 'asc' } }, form: true },
    });
    if (!v) throw new AppError('NOT_FOUND', 'Form version not found');
    return v;
  };
  const draftOf = async (tx, versionId) => {
    const v = await getVersion(tx, versionId);
    if (v.status !== 'DRAFT')
      throw new AppError('INVALID_STATE', 'Only a draft can be edited. Create a new draft first.');
    return v;
  };
  const summary = (v) =>
    v
      ? {
          id: v.id,
          version: v.version,
          status: v.status,
          publishedAt: v.publishedAt,
          changeNote: v.changeNote,
        }
      : null;

  /** Keys used by earlier versions of the form, with the type and flags they last had. */
  async function history(tx, formId, exceptVersionId) {
    const rows = await tx.formField.findMany({
      where: {
        version: {
          formId,
          id: { not: exceptVersionId },
          status: { in: ['PUBLISHED', 'ARCHIVED'] },
        },
      },
      include: { version: { select: { version: true } } },
      orderBy: { version: { version: 'asc' } },
    });
    const latest = new Map();
    for (const f of rows) latest.set(f.key, f); // later versions overwrite earlier ones
    return latest;
  }

  /** Everything that blocks publishing: structure, then consistency with earlier versions of the same form. */
  async function problemsFor(tx, v, snapshot) {
    const problems = [...validateSnapshot(snapshot)];
    const past = await history(tx, v.formId, v.id);
    const keys = new Map(snapshot.fields.map((f) => [f.key, f]));
    for (const [key, old] of past) {
      const now = keys.get(key);
      if (now && now.type !== old.type)
        problems.push(
          `${key}: type changed from ${old.type} to ${now.type}. Reports on "${key}" would mix two meanings. Use a new key instead.`,
        );
      if (now && old.isSensitive && !now.isSensitive)
        problems.push(`${key}: it was marked sensitive before and must stay sensitive`);
      if (old.systemKey && (!now || now.systemKey !== old.systemKey))
        problems.push(`${key}: system field ${old.systemKey} cannot be removed`);
    }
    return problems;
  }

  return {
    async list() {
      const forms = await prisma.formDefinition.findMany({
        where: { deletedAt: null },
        include: {
          versions: { orderBy: { version: 'desc' } },
          department: { select: { id: true, name: true } },
        },
        orderBy: [{ purpose: 'asc' }, { key: 'asc' }],
      });
      return forms.map((f) => ({
        id: f.id,
        key: f.key,
        name: f.name,
        purpose: f.purpose,
        department: f.department,
        published: summary(f.versions.find((v) => v.status === 'PUBLISHED')),
        draft: summary(f.versions.find((v) => v.status === 'DRAFT')),
      }));
    },

    async get(id) {
      const f = await prisma.formDefinition.findFirst({
        where: { id, deletedAt: null },
        include: {
          versions: {
            orderBy: { version: 'desc' },
            include: { fields: { orderBy: { position: 'asc' } } },
          },
        },
      });
      if (!f) throw new AppError('NOT_FOUND', 'Form not found');
      return {
        id: f.id,
        key: f.key,
        name: f.name,
        purpose: f.purpose,
        departmentId: f.departmentId,
        description: f.description,
        versions: f.versions.map(summary),
        published: f.versions.find((v) => v.status === 'PUBLISHED') ?? null,
        draft: f.versions.find((v) => v.status === 'DRAFT') ?? null,
      };
    },

    /** Any signed-in user may read a version (the renderer needs the labels); fields only, no admin data. */
    async readVersion(id) {
      const v = await getVersion(prisma, id);
      return {
        id: v.id,
        formId: v.formId,
        formKey: v.form.key,
        version: v.version,
        status: v.status,
        snapshot: v.snapshot ?? buildSnapshot(v.fields),
      };
    },

    createDefinition: (ctx, input) =>
      prisma.$transaction(async (tx) => {
        if (await tx.formDefinition.findUnique({ where: { key: input.key } }))
          throw new AppError('CONFLICT', 'A form with this key already exists');
        const form = await tx.formDefinition.create({ data: input });
        const draft = await tx.formVersion.create({
          data: { formId: form.id, version: 1, status: 'DRAFT', createdById: ctx.userId },
        });
        await audit(tx, ctx, {
          action: 'form.create',
          entityType: 'FormDefinition',
          entityId: form.id,
          after: { key: form.key },
        });
        return { id: form.id, key: form.key, draftVersionId: draft.id };
      }),

    /** The draft starts as a copy of the published version (or of any older one, to restore it). */
    newDraft: (ctx, formId, fromVersionId) =>
      prisma.$transaction(async (tx) => {
        const versions = await tx.formVersion.findMany({
          where: { formId },
          orderBy: { version: 'desc' },
          include: { fields: true },
        });
        if (!versions.length) throw new AppError('NOT_FOUND', 'Form not found');
        if (versions.some((v) => v.status === 'DRAFT'))
          throw new AppError('CONFLICT', 'There is already a draft');
        const source = fromVersionId
          ? versions.find((v) => v.id === fromVersionId)
          : versions.find((v) => v.status === 'PUBLISHED');
        if (fromVersionId && !source) throw new AppError('NOT_FOUND', 'Version not found');
        const draft = await tx.formVersion.create({
          data: {
            formId,
            version: versions[0].version + 1,
            status: 'DRAFT',
            createdById: ctx.userId,
          },
        });
        if (source?.fields.length) {
          await tx.formField.createMany({
            data: source.fields.map(({ id: _id, versionId: _v, ...f }) => ({
              ...f,
              versionId: draft.id,
            })),
          });
        }
        await audit(tx, ctx, {
          action: 'form.draft_created',
          entityType: 'FormDefinition',
          entityId: formId,
          after: { version: draft.version, copiedFrom: source?.version ?? null },
        });
        return { id: draft.id, version: draft.version };
      }),

    addField: (ctx, versionId, input) =>
      prisma.$transaction(async (tx) => {
        const v = await draftOf(tx, versionId);
        if (v.fields.some((f) => f.key === input.key))
          throw new AppError('CONFLICT', `A field with key "${input.key}" already exists`);
        const position = input.position ?? (v.fields.at(-1)?.position ?? 0) + 1;
        if (input.position != null)
          await tx.formField.updateMany({
            where: { versionId, position: { gte: position } },
            data: { position: { increment: 1 } },
          });
        const field = await tx.formField.create({ data: { ...input, position, versionId } });
        await audit(tx, ctx, {
          action: 'form.field_added',
          entityType: 'FormDefinition',
          entityId: v.formId,
          after: { key: field.key, type: field.type },
        });
        return field;
      }),

    updateField: (ctx, fieldId, input) =>
      prisma.$transaction(async (tx) => {
        const field = await tx.formField.findUnique({
          where: { id: fieldId },
          include: { version: true },
        });
        if (!field) throw new AppError('NOT_FOUND', 'Field not found');
        const v = await draftOf(tx, field.versionId);
        if (field.systemKey) {
          if (input.type && input.type !== field.type)
            throw new AppError('INVALID_STATE', 'The type of a system field cannot change');
          if (input.required === false)
            throw new AppError('INVALID_STATE', 'A system field cannot be made optional');
          if (input.key && input.key !== field.key)
            throw new AppError('INVALID_STATE', 'The key of a system field cannot change');
        }
        if (input.key && input.key !== field.key) {
          if (v.fields.some((f) => f.key === input.key))
            throw new AppError('CONFLICT', `A field with key "${input.key}" already exists`);
          if ((await history(tx, v.formId, v.id)).has(field.key))
            throw new AppError(
              'INVALID_STATE',
              'This key was already published and cannot be renamed (reports depend on it)',
            );
        }
        const after = await tx.formField.update({ where: { id: fieldId }, data: input });
        await audit(tx, ctx, {
          action: 'form.field_updated',
          entityType: 'FormDefinition',
          entityId: v.formId,
          before: { key: field.key, label: field.label, type: field.type },
          after: { key: after.key, label: after.label, type: after.type },
        });
        return after;
      }),

    removeField: (ctx, fieldId) =>
      prisma.$transaction(async (tx) => {
        const field = await tx.formField.findUnique({ where: { id: fieldId } });
        if (!field) throw new AppError('NOT_FOUND', 'Field not found');
        const v = await draftOf(tx, field.versionId);
        if (field.systemKey)
          throw new AppError(
            'INVALID_STATE',
            `"${field.label}" is a system field (${field.systemKey}) and cannot be removed`,
          );
        await tx.formField.delete({ where: { id: fieldId } });
        await audit(tx, ctx, {
          action: 'form.field_removed',
          entityType: 'FormDefinition',
          entityId: v.formId,
          before: { key: field.key },
        });
      }),

    reorder: (ctx, versionId, ids) =>
      prisma.$transaction(async (tx) => {
        const v = await draftOf(tx, versionId);
        if (ids.length !== v.fields.length || !v.fields.every((f) => ids.includes(f.id)))
          throw new AppError('VALIDATION_FAILED', 'List every field of the draft exactly once');
        await Promise.all(
          ids.map((id, i) => tx.formField.update({ where: { id }, data: { position: i + 1 } })),
        );
        await audit(tx, ctx, {
          action: 'form.fields_reordered',
          entityType: 'FormDefinition',
          entityId: v.formId,
        });
      }),

    /** What publishing the draft would change, and what would block it. */
    async preflight(versionId) {
      const v = await getVersion(prisma, versionId);
      const snapshot = buildSnapshot(v.fields);
      const published = await prisma.formVersion.findFirst({
        where: { formId: v.formId, status: 'PUBLISHED' },
      });
      const problems = await problemsFor(prisma, v, snapshot);
      return { problems, diff: diffSnapshots(published?.snapshot ?? null, snapshot) };
    },

    publish: (ctx, versionId, changeNote) =>
      prisma.$transaction(async (tx) => {
        const v = await draftOf(tx, versionId);
        const snapshot = buildSnapshot(v.fields);
        const problems = await problemsFor(tx, v, snapshot);
        if (problems.length)
          throw new AppError(
            'VALIDATION_FAILED',
            `The form cannot be published: ${problems[0]}`,
            problems.map((message) => ({ path: 'fields', message })),
          );

        const published = await tx.formVersion.findFirst({
          where: { formId: v.formId, status: 'PUBLISHED' },
        });
        const diff = diffSnapshots(published?.snapshot ?? null, snapshot);
        if (published?.snapshotHash === hashOf(snapshot))
          throw new AppError(
            'INVALID_STATE',
            'Nothing to publish: the draft is the same as the published form',
          );
        if (published)
          await tx.formVersion.update({
            where: { id: published.id },
            data: { status: 'ARCHIVED' },
          });
        const after = await tx.formVersion.update({
          where: { id: versionId },
          data: {
            status: 'PUBLISHED',
            snapshot,
            snapshotHash: hashOf(snapshot),
            changeNote,
            publishedById: ctx.userId,
            publishedAt: clock.now(),
          },
        });
        await audit(tx, ctx, {
          action: 'form.publish',
          entityType: 'FormDefinition',
          entityId: v.formId,
          after: { version: after.version, diff },
          reason: changeNote,
        });
        return { version: summary(after), diff };
      }),

    /** Try sample answers against a draft or published version (the editor's preview). */
    async validateSample(versionId, answers) {
      const v = await getVersion(prisma, versionId);
      const snapshot = v.snapshot ?? buildSnapshot(v.fields);
      const problems = validateSnapshot(snapshot);
      if (problems.length)
        throw new AppError(
          'VALIDATION_FAILED',
          problems[0],
          problems.map((message) => ({ path: 'fields', message })),
        );
      const r = compileForm(snapshot).safeParse(answers);
      return r.success
        ? { valid: true, output: r.data }
        : {
            valid: false,
            errors: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
          };
    },
  };
}

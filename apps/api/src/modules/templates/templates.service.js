import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { audit } from '../audit/audit.service.js';
import { getEvent } from '../notifications/events.registry.js';
import {
  assertCompiles,
  findUnknownVariables,
  globalVariables,
  render,
  sanitizeEmailHtml,
  stripHtml,
} from './template.engine.js';

const GLOBAL_SAMPLE = globalVariables({
  companyName: 'Second Source',
  appUrl: 'https://saf.example',
  recipientName: 'Sample Person',
});
const sampleFor = (eventKey) => ({ ...GLOBAL_SAMPLE, ...(getEvent(eventKey)?.sample ?? {}) });

const resolvePath = (obj, path) => path.split('.').reduce((v, k) => v?.[k], obj);

/** Most specific published template wins: (event, channel, locale, department, designation) → … → locale 'en'. */
export async function pickTemplateVersion(
  prisma,
  { eventKey, channel, locale = 'en', departmentId = null, designationKey = null },
) {
  const rows = await prisma.messageTemplate.findMany({
    where: { eventKey, channel, deletedAt: null, isEnabled: true, locale: { in: [locale, 'en'] } },
    include: {
      versions: { where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' }, take: 1 },
    },
  });
  const usable = rows.filter(
    (t) =>
      t.versions.length &&
      (t.departmentId == null || t.departmentId === departmentId) &&
      (t.designationKey == null || t.designationKey === designationKey),
  );
  const score = (t) =>
    (t.locale === locale ? 100 : 0) +
    (t.departmentId != null ? 2 : 0) +
    (t.designationKey != null ? 1 : 0);
  usable.sort((a, b) => score(b) - score(a));
  const best = usable[0];
  return best ? { template: best, version: best.versions[0] } : null;
}

/** Renders one published version for a channel. Email bodies are wrapped in the published layout. */
export async function renderVersion(prisma, version, channel, variables) {
  if (channel === 'EMAIL') {
    const inner = render(version.bodyHtml ?? '', variables);
    const layout = await prisma.messageTemplate.findUnique({
      where: { key: 'layout.email' },
      include: {
        versions: { where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' }, take: 1 },
      },
    });
    const layoutHtml = layout?.versions[0]?.bodyHtml;
    const html = layoutHtml ? render(layoutHtml, { ...variables, body: inner }) : inner;
    const text = version.bodyText ? render(version.bodyText, variables) : stripHtml(inner);
    return { subject: render(version.subject ?? '', variables), html, text };
  }
  if (channel === 'WHATSAPP') {
    return {
      subject: null,
      text: version.bodyText ? render(version.bodyText, variables) : null,
      whatsapp: {
        templateName: version.waTemplateName,
        language: version.waLanguage ?? 'en',
        params: (version.waParams ?? []).map((p) => resolvePath(variables, p) ?? ''),
      },
    };
  }
  return {
    subject: version.subject ? render(version.subject, variables) : null,
    text: render(version.bodyText ?? '', variables),
  };
}

export function createTemplatesService({ prisma }) {
  const getVersion = async (tx, id) => {
    const v = await tx.messageTemplateVersion.findUnique({
      where: { id },
      include: { template: true },
    });
    if (!v) throw new AppError('NOT_FOUND', 'Template version not found');
    return v;
  };
  const view = (t) => ({
    id: t.id,
    key: t.key,
    name: t.name,
    category: t.category,
    eventKey: t.eventKey,
    channel: t.channel,
    locale: t.locale,
    departmentId: t.departmentId,
    designationKey: t.designationKey,
    isEnabled: t.isEnabled,
    versions: (t.versions ?? []).map((v) => ({
      id: v.id,
      version: v.version,
      status: v.status,
      publishedAt: v.publishedAt,
      changeNote: v.changeNote,
    })),
  });

  // A final-interview invitation must not tell the candidate they are "selected": the CEO has not decided yet.
  const BANNED = { 'final_interview.invited': [/\bselected\b/i, /\bselection\b/i] };

  /** Syntax and variable checks shared by publish and preview. */
  function validateVersion(template, v) {
    for (const [label, src] of [
      ['Subject', v.subject],
      ['HTML body', v.bodyHtml],
      ['Text body', v.bodyText],
    ]) {
      if (!src) continue;
      assertCompiles(src, label);
      const banned = (BANNED[template.eventKey] ?? []).find((re) => re.test(src));
      if (banned)
        throw new AppError(
          'VALIDATION_FAILED',
          `${label} must not use the word "${src.match(banned)[0]}": the candidate has not been selected yet`,
          [{ path: label, message: 'Wording not allowed for this message' }],
        );
      if (template.eventKey) {
        const unknown = findUnknownVariables(src, sampleFor(template.eventKey));
        if (unknown.length)
          throw new AppError(
            'VALIDATION_FAILED',
            `${label} uses variables this event does not provide: ${unknown.join(', ')}`,
            unknown.map((u) => ({ path: u, message: 'Unknown variable' })),
          );
      }
    }
    if (template.channel === 'EMAIL' && !v.subject)
      throw new AppError('VALIDATION_FAILED', 'An email template needs a subject');
    if (template.channel !== 'WHATSAPP' && !v.bodyHtml && !v.bodyText)
      throw new AppError('VALIDATION_FAILED', 'The template has no body');
  }

  return {
    async list({ eventKey, channel } = {}) {
      const rows = await prisma.messageTemplate.findMany({
        where: {
          deletedAt: null,
          ...(eventKey ? { eventKey } : {}),
          ...(channel ? { channel } : {}),
        },
        include: { versions: { orderBy: { version: 'desc' } } },
        orderBy: [{ category: 'asc' }, { key: 'asc' }],
      });
      return rows.map(view);
    },

    async get(id) {
      const t = await prisma.messageTemplate.findFirst({
        where: { id, deletedAt: null },
        include: { versions: { orderBy: { version: 'desc' } } },
      });
      if (!t) throw new AppError('NOT_FOUND', 'Template not found');
      return { ...view(t), versions: t.versions };
    },

    create: (ctx, input) =>
      prisma.$transaction(async (tx) => {
        if (await tx.messageTemplate.findUnique({ where: { key: input.key } }))
          throw new AppError('CONFLICT', 'A template with this key already exists');
        const { subject, bodyHtml, bodyText, waTemplateName, waLanguage, waParams, ...head } =
          input;
        const t = await tx.messageTemplate.create({
          data: {
            ...head,
            versions: {
              create: {
                version: 1,
                status: 'DRAFT',
                subject,
                bodyHtml,
                bodyText,
                waTemplateName,
                waLanguage,
                waParams,
                createdById: ctx.userId,
              },
            },
          },
          include: { versions: true },
        });
        await audit(tx, ctx, {
          action: 'template.create',
          entityType: 'MessageTemplate',
          entityId: t.id,
          after: { key: t.key },
        });
        return view(t);
      }),

    /** New draft, copied from the published version when there is no draft yet. */
    newDraft: (ctx, templateId) =>
      prisma.$transaction(async (tx) => {
        const versions = await tx.messageTemplateVersion.findMany({
          where: { templateId },
          orderBy: { version: 'desc' },
        });
        if (!versions.length) throw new AppError('NOT_FOUND', 'Template not found');
        if (versions.some((v) => v.status === 'DRAFT'))
          throw new AppError('CONFLICT', 'There is already a draft');
        const src = versions.find((v) => v.status === 'PUBLISHED') ?? versions[0];
        const {
          id: _id,
          createdAt: _c,
          publishedAt: _p,
          status: _s,
          version: _version,
          changeNote: _n,
          ...copy
        } = src;
        const draft = await tx.messageTemplateVersion.create({
          data: {
            ...copy,
            version: versions[0].version + 1,
            status: 'DRAFT',
            createdById: ctx.userId,
          },
        });
        await audit(tx, ctx, {
          action: 'template.draft_created',
          entityType: 'MessageTemplate',
          entityId: templateId,
          after: { version: draft.version },
        });
        return draft;
      }),

    updateDraft: (ctx, versionId, input) =>
      prisma.$transaction(async (tx) => {
        const v = await getVersion(tx, versionId);
        if (v.status !== 'DRAFT')
          throw new AppError('INVALID_STATE', 'Only a draft can be edited. Create a new draft.');
        const data = {
          ...input,
          ...(input.bodyHtml != null ? { bodyHtml: sanitizeEmailHtml(input.bodyHtml) } : {}),
        };
        const after = await tx.messageTemplateVersion.update({ where: { id: versionId }, data });
        await audit(tx, ctx, {
          action: 'template.draft_updated',
          entityType: 'MessageTemplate',
          entityId: v.templateId,
          before: { version: v.version },
          after: { version: v.version },
        });
        return after;
      }),

    publish: (ctx, versionId, changeNote) =>
      prisma.$transaction(async (tx) => {
        const v = await getVersion(tx, versionId);
        if (v.status !== 'DRAFT')
          throw new AppError('INVALID_STATE', 'Only a draft can be published');
        const clean = { ...v, bodyHtml: v.bodyHtml ? sanitizeEmailHtml(v.bodyHtml) : v.bodyHtml };
        validateVersion(v.template, clean);
        await tx.messageTemplateVersion.updateMany({
          where: { templateId: v.templateId, status: 'PUBLISHED' },
          data: { status: 'ARCHIVED' },
        });
        const after = await tx.messageTemplateVersion.update({
          where: { id: versionId },
          data: {
            status: 'PUBLISHED',
            bodyHtml: clean.bodyHtml,
            changeNote,
            publishedAt: clock.now(),
          },
        });
        await audit(tx, ctx, {
          action: 'template.publish',
          entityType: 'MessageTemplate',
          entityId: v.templateId,
          after: { version: after.version },
          reason: changeNote,
        });
        return after;
      }),

    /** Renders any version (draft or published) with the event's sample data, or with `sample` merged on top. */
    async preview(versionId, sample = {}) {
      const v = await getVersion(prisma, versionId);
      validateVersion(v.template, v);
      const variables = { ...sampleFor(v.template.eventKey), ...sample };
      return renderVersion(prisma, v, v.template.channel, variables);
    },
  };
}

import { compileForm } from '@saf/schemas';
import { sanitizeRichHtml } from '../../lib/richText.js';
import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';

const MASK = '[masked]';
const bytesToText = (b) => Buffer.from(b).toString(); // Prisma returns Bytes as a Uint8Array

/** Last four characters only: enough to recognise a number, not enough to use it. */
export const maskValue = (v) => {
  const s = String(v ?? '');
  return s.length <= 4 ? '••••' : `••••${s.slice(-4)}`;
};

const splitAnswers = (snapshot, clean) => {
  const plain = {};
  const sensitive = {};
  const system = {};
  for (const f of snapshot.fields) {
    if (!(f.key in clean)) continue;
    (f.isSensitive ? sensitive : plain)[f.key] = clean[f.key];
    if (f.systemKey) system[f.systemKey] = clean[f.key];
  }
  return { plain, sensitive, system };
};

const maskedForAudit = (snapshot, answers) =>
  Object.fromEntries(
    Object.entries(answers).map(([k, v]) => [
      k,
      snapshot.fields.find((f) => f.key === k)?.isSensitive ? MASK : v,
    ]),
  );

/**
 * Submissions: validate against the version the person saw, split sensitive answers into the encrypted column,
 * link uploaded files. Callers (circulars, applications, enrollment …) own the permission check and pass `tx`.
 */
export function createSubmissionsService({ crypto }) {
  const versionOf = async (tx, id, { requirePublished = false } = {}) => {
    const v = await tx.formVersion.findUnique({ where: { id } });
    if (!v || !v.snapshot) throw new AppError('NOT_FOUND', 'Form version not found');
    if (requirePublished && v.status !== 'PUBLISHED')
      throw new AppError('INVALID_STATE', 'This form version is no longer open for new answers');
    return v;
  };

  function parse(snapshot, answers) {
    const r = compileForm(snapshot).safeParse(answers ?? {});
    if (!r.success) {
      const details = r.error.issues.map((i) => ({
        path: `answers.${i.path.join('.')}`,
        message: i.message,
      }));
      throw new AppError('VALIDATION_FAILED', 'Some answers are invalid', details);
    }
    // Formatted answers are stored in their safe form: whoever reads them later can render them as they are.
    for (const f of snapshot.fields)
      if (f.type === 'RICH_TEXT' && typeof r.data[f.key] === 'string')
        r.data[f.key] = sanitizeRichHtml(r.data[f.key]);
    return r.data;
  }

  /** File ids must exist, belong to this uploader (user or candidate token) and match the field's accept list. */
  async function checkFiles(tx, snapshot, clean, owner) {
    const links = [];
    for (const f of snapshot.fields.filter(
      (x) => (x.type === 'FILE' || x.type === 'IMAGE') && clean[x.key],
    )) {
      const files = await tx.file.findMany({
        where: { id: { in: clean[f.key] }, deletedAt: null },
      });
      if (files.length !== clean[f.key].length)
        throw new AppError('VALIDATION_FAILED', 'A file was not found', [
          { path: `answers.${f.key}`, message: 'Upload the file again' },
        ]);
      for (const file of files) {
        const mine =
          (owner?.userId && file.uploadedByUserId === owner.userId) ||
          (owner?.tokenId && file.uploadedViaToken === owner.tokenId) ||
          owner?.allowedFileIds?.includes(file.id);
        if (!mine)
          throw new AppError('VALIDATION_FAILED', 'A file does not belong to you', [
            { path: `answers.${f.key}`, message: 'Upload the file again' },
          ]);
        if (f.config?.accept?.length && !f.config.accept.includes(file.mimeType))
          throw new AppError('VALIDATION_FAILED', 'This file type is not accepted here', [
            { path: `answers.${f.key}`, message: `Allowed: ${f.config.accept.join(', ')}` },
          ]);
        if (f.config?.maxSizeMb && file.sizeBytes > f.config.maxSizeMb * 1024 * 1024)
          throw new AppError('VALIDATION_FAILED', 'The file is too large', [
            { path: `answers.${f.key}`, message: `Maximum ${f.config.maxSizeMb} MB` },
          ]);
        links.push({ fieldKey: f.key, fileId: file.id });
      }
    }
    return links;
  }

  const encrypt = (sensitive) =>
    Object.keys(sensitive).length ? Buffer.from(crypto.encryptJson(sensitive)) : null;

  return {
    /** Returns { submission, systemValues }: systemValues maps system keys to the cleaned values for the domain columns. */
    async submit(tx, ctx, { formVersionId, subjectType, subjectId, answers, owner }) {
      const version = await versionOf(tx, formVersionId, { requirePublished: true });
      const clean = parse(version.snapshot, answers);
      const links = await checkFiles(tx, version.snapshot, clean, owner ?? { userId: ctx?.userId });
      const { plain, sensitive, system } = splitAnswers(version.snapshot, clean);
      const submission = await tx.formSubmission.create({
        data: {
          versionId: version.id,
          subjectType,
          subjectId: String(subjectId),
          answers: plain,
          answersEnc: encrypt(sensitive),
          submittedByUserId: ctx?.userId ?? null,
        },
      });
      if (links.length)
        await tx.formSubmissionFile.createMany({
          data: links.map((l) => ({ ...l, submissionId: submission.id })),
        });
      return { submission, systemValues: system };
    },

    /** Edit against the submission's own version. Bumps `revision`; the audit row masks sensitive values. */
    async edit(tx, ctx, submissionId, answers, { owner } = {}) {
      const before = await tx.formSubmission.findUnique({
        where: { id: submissionId },
        include: { version: true },
      });
      if (!before) throw new AppError('NOT_FOUND', 'Submission not found');
      const snapshot = before.version.snapshot;
      const clean = parse(snapshot, answers);
      const links = await checkFiles(tx, snapshot, clean, owner ?? { userId: ctx?.userId });
      const { plain, sensitive, system } = splitAnswers(snapshot, clean);
      const oldSensitive = before.answersEnc
        ? crypto.decryptJson(bytesToText(before.answersEnc))
        : {};
      const after = await tx.formSubmission.update({
        where: { id: submissionId },
        data: { answers: plain, answersEnc: encrypt(sensitive), revision: { increment: 1 } },
      });
      await tx.formSubmissionFile.deleteMany({ where: { submissionId } });
      if (links.length)
        await tx.formSubmissionFile.createMany({
          data: links.map((l) => ({ ...l, submissionId })),
        });
      await audit(tx, ctx, {
        action: 'form_submission.edit',
        entityType: 'FormSubmission',
        entityId: submissionId,
        before: {
          revision: before.revision,
          answers: maskedForAudit(snapshot, { ...before.answers, ...oldSensitive }),
        },
        after: { revision: after.revision, answers: maskedForAudit(snapshot, clean) },
      });
      return { submission: after, systemValues: system };
    },

    /** Answers with the labels of the version the person saw. Sensitive values are masked unless `reveal` (audited). */
    async read(tx, ctx, submissionId, { reveal = false } = {}) {
      const s = await tx.formSubmission.findUnique({
        where: { id: submissionId },
        include: { version: true },
      });
      if (!s) throw new AppError('NOT_FOUND', 'Submission not found');
      const secrets = s.answersEnc ? crypto.decryptJson(bytesToText(s.answersEnc)) : {};
      if (reveal && Object.keys(secrets).length)
        await audit(tx, ctx, {
          action: 'form_submission.reveal',
          entityType: 'FormSubmission',
          entityId: submissionId,
        });
      const all = { ...s.answers, ...secrets };
      const items = s.version.snapshot.fields
        .filter((f) => f.type !== 'SECTION' && f.key in all)
        .map((f) => ({
          key: f.key,
          label: f.label,
          type: f.type,
          sensitive: f.isSensitive,
          value: f.isSensitive && !reveal ? maskValue(all[f.key]) : all[f.key],
        }));
      return {
        id: s.id,
        revision: s.revision,
        versionId: s.versionId,
        version: s.version.version,
        items,
      };
    },

    /** Rows for a CSV export: sensitive columns never appear. */
    async exportRows(tx, { formVersionId, subjectType }) {
      const v = await versionOf(tx, formVersionId);
      const columns = v.snapshot.fields.filter((f) => f.type !== 'SECTION' && !f.isSensitive);
      const subs = await tx.formSubmission.findMany({
        where: { versionId: formVersionId, ...(subjectType ? { subjectType } : {}) },
        orderBy: { submittedAt: 'asc' },
      });
      return {
        columns: columns.map((c) => ({ key: c.key, label: c.label })),
        rows: subs.map((s) => ({
          id: s.id,
          submittedAt: s.submittedAt,
          ...Object.fromEntries(columns.map((c) => [c.key, s.answers[c.key] ?? ''])),
        })),
      };
    },
  };
}

export const toCsv = ({ columns, rows }) => {
  const esc = (v) => {
    const s = Array.isArray(v)
      ? v.join('; ')
      : v instanceof Date
        ? v.toISOString()
        : String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    ['id', 'submittedAt', ...columns.map((c) => c.label)].map(esc).join(','),
    ...rows.map((r) =>
      ['id', 'submittedAt', ...columns.map((c) => c.key)].map((k) => esc(r[k])).join(','),
    ),
  ].join('\n');
};

import { randomUUID } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { clock, dhakaDate } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { getSetting } from '../../lib/settings.js';
import { issueToken, sha256 } from '../../lib/tokens.js';
import { createUploadToken } from '../../lib/signedLink.js';
import { audit } from '../audit/audit.service.js';
import { createSubmissionsService } from '../forms/submissions.service.js';

const DAY_MS = 24 * 3600 * 1000;

/** Candidate-facing steps (Applied → Review → Interview → Final interview → Decision) from the internal status. */
const STEP_OF = {
  APPLIED: 'APPLIED',
  ON_HOLD: 'REVIEW',
  SHORTLIST_PENDING: 'REVIEW',
  REJECTED: 'REVIEW',
  WITHDRAWN: 'APPLIED',
  INTERVIEW_INVITED: 'INTERVIEW',
  INTERVIEW_BOOKED: 'INTERVIEW',
  INTERVIEWED: 'INTERVIEW',
  CEO_CHOICE_PENDING: 'INTERVIEW',
  FINAL_INVITED: 'FINAL_INTERVIEW',
  FINAL_BOOKED: 'FINAL_INTERVIEW',
  CEO_DECISION_PENDING: 'DECISION',
  SELECTED: 'DECISION',
};
const STEP_LABEL = {
  APPLIED: 'Applied',
  REVIEW: 'Review',
  INTERVIEW: 'Interview',
  FINAL_INTERVIEW: 'Final interview',
  DECISION: 'Decision',
};
const STEP_MESSAGE = {
  APPLIED: 'We received your application. Our team will look at it soon.',
  REVIEW: 'Your application is under review.',
  INTERVIEW: 'You are in the interview stage. Please check your email for the booking details.',
  FINAL_INTERVIEW: 'You are invited to a final interview. Please check your email for the details.',
  DECISION: 'Your application is in its final stage. We will contact you.',
};

const nidDigits = (v) => String(v ?? '').replace(/\D/g, '');

export function createApplicationsService(deps) {
  const { prisma, crypto, env } = deps;
  const submissions = createSubmissionsService({ crypto });
  const secret = env.SESSION_SECRET;
  const today = () => new Date(dhakaDate(clock.now()));

  /** Application form of a circular: its own choice, else the department variant, else the default. */
  async function formFor(tx, circular) {
    const dept = await tx.department.findUnique({
      where: { id: circular.departmentId },
      select: { code: true },
    });
    const keys = [`application.${dept.code.toLowerCase()}`, 'application.default'];
    const candidates = circular.applicationFormId
      ? await tx.formDefinition.findMany({
          where: { id: circular.applicationFormId, deletedAt: null },
        })
      : await tx.formDefinition.findMany({ where: { key: { in: keys }, deletedAt: null } });
    const chosen = circular.applicationFormId
      ? candidates[0]
      : keys.map((k) => candidates.find((c) => c.key === k)).find(Boolean);
    const version =
      chosen &&
      (await tx.formVersion.findFirst({ where: { formId: chosen.id, status: 'PUBLISHED' } }));
    if (!version)
      throw new AppError('INVALID_STATE', 'The application form is not available right now');
    return version;
  }

  async function openCircular(tx, slug) {
    const c = await tx.circular.findFirst({
      where: { slug, status: { in: ['PUBLISHED', 'CLOSED'] } },
      include: { department: { select: { name: true } } },
    });
    if (!c) throw new AppError('NOT_FOUND', 'Job not found');
    if (c.status !== 'PUBLISHED' || c.deadline < today())
      throw new AppError('INVALID_STATE', 'This position is closed');
    return c;
  }

  const eventPayload = (candidate, circular, token, extra = {}) => ({
    candidate: {
      id: candidate.id,
      name: candidate.fullName,
      email: candidate.email,
      phone: candidate.phone,
      whatsappConsent: candidate.whatsappConsent,
    },
    circularTitle: circular.title,
    departmentName: circular.department.name,
    departmentId: circular.departmentId,
    token,
    ...extra,
  });

  async function statusToken(tx, applicationId, { revokeOld = false } = {}) {
    const days = await getSetting(prisma, 'hiring.status_link_days');
    // Unlimited uses until it expires; a resent link never kills the one already in the candidate's inbox.
    return issueToken(tx, {
      purpose: 'APPLICATION_STATUS',
      subjectType: 'APPLICATION',
      subjectId: applicationId,
      ttlMs: days * DAY_MS,
      maxUses: 0,
      revokeOld,
    });
  }

  /** Duplicate: tell the candidate where their application is, by email only. Never reveal it in the response. */
  async function duplicate(circular, existing, candidate) {
    await prisma.$transaction(async (tx) => {
      const token = await statusToken(tx, existing.id);
      await emit(
        tx,
        'application.status_link_resent',
        { entityType: 'Application', entityId: existing.id },
        eventPayload(candidate, circular, token),
      );
      await audit(
        tx,
        { candidateId: candidate.id },
        {
          action: 'application.duplicate_attempt',
          entityType: 'Application',
          entityId: existing.id,
        },
      );
    });
    throw new AppError(
      'CONFLICT',
      'You have already applied for this position. We sent your status link to your email.',
      [
        {
          path: 'answers.email',
          message: 'You have already applied for this position',
          reason: 'ALREADY_APPLIED',
        },
      ],
    );
  }

  async function lookupToken(raw) {
    const t = await prisma.actionToken.findUnique({
      where: { tokenHash: sha256(String(raw ?? '')) },
    });
    if (!t || t.purpose !== 'APPLICATION_STATUS' || t.revokedAt || t.expiresAt <= clock.now())
      throw new AppError('TOKEN_INVALID', 'This link is not valid any more');
    return t;
  }

  async function applicationOf(token) {
    const t = await lookupToken(token);
    const app = await prisma.application.findUnique({
      where: { id: t.subjectId },
      include: {
        circular: { include: { department: { select: { name: true } } } },
        candidate: true,
        submission: { include: { version: true } },
      },
    });
    if (!app) throw new AppError('TOKEN_INVALID', 'This link is not valid any more');
    return app;
  }

  const canEdit = (app) => app.status === 'APPLIED' && app.editableUntil == null;

  async function rejectionSent(app) {
    if (app.status !== 'REJECTED') return false;
    return (
      (await prisma.notification.count({
        where: {
          entityType: 'Application',
          entityId: app.id,
          eventKey: { startsWith: 'rejection.' },
          status: { in: ['SENT', 'DELIVERED', 'READ'] },
        },
      })) > 0
    );
  }

  /** Columns on the candidate from the system fields of the form. */
  function candidateColumns(sys) {
    const nid = nidDigits(sys['candidate.nid']);
    return {
      fullName: sys['candidate.full_name'],
      phone: sys['candidate.phone'] ?? null,
      fatherName: sys['candidate.father_name'] ?? null,
      address: sys['candidate.address'] ?? null,
      ...(nid
        ? {
            nidEnc: Buffer.from(crypto.encrypt(nid)),
            nidHash: crypto.blindIndex(nid),
            nidLast4: nid.slice(-4),
          }
        : {}),
    };
  }

  return {
    /** What the apply page needs: the form to fill and a 30-minute upload session for the CV. */
    async formFor(slug) {
      const c = await openCircular(prisma, slug);
      const version = await formFor(prisma, c);
      const { token } = createUploadToken(secret, { scope: `circular:${c.id}` });
      return {
        versionId: version.id,
        snapshot: version.snapshot,
        uploadToken: token,
        circular: { title: c.title, department: c.department.name },
      };
    },

    async submit({ slug, versionId, answers, uploadTid, ip }) {
      const circular = await openCircular(prisma, slug);
      const version = await formFor(prisma, circular);
      if (version.id !== versionId)
        throw new AppError(
          'INVALID_STATE',
          'The form was updated while you were filling it. Reload the page and try again.',
        );

      const email = String(answers?.email ?? '')
        .trim()
        .toLowerCase();
      if (email) {
        const known = await prisma.candidate.findUnique({ where: { email } });
        const existing =
          known &&
          (await prisma.application.findUnique({
            where: { circularId_candidateId: { circularId: circular.id, candidateId: known.id } },
          }));
        if (existing) await duplicate(circular, existing, known);
      }

      const applicationId = randomUUID();
      try {
        return await prisma.$transaction(async (tx) => {
          const { submission, systemValues: sys } = await submissions.submit(tx, null, {
            formVersionId: version.id,
            subjectType: 'APPLICATION',
            subjectId: applicationId,
            answers,
            owner: { tokenId: uploadTid },
          });
          const cols = candidateColumns(sys);
          const consent = sys['candidate.whatsapp_consent'] === true;
          const prior = await tx.candidate.findUnique({ where: { email: sys['candidate.email'] } });
          const candidate = await tx.candidate.upsert({
            where: { email: sys['candidate.email'] },
            create: {
              email: sys['candidate.email'],
              ...cols,
              whatsappConsent: consent,
              whatsappConsentAt: consent ? clock.now() : null,
            },
            update: {
              ...cols,
              whatsappConsent: consent,
              ...(consent && !prior?.whatsappConsent ? { whatsappConsentAt: clock.now() } : {}),
            },
          });
          const app = await tx.application.create({
            data: {
              id: applicationId,
              circularId: circular.id,
              candidateId: candidate.id,
              submissionId: submission.id,
              cvFileId: sys['application.cv']?.[0] ?? null,
              expectedSalary: sys['application.expected_salary'] ?? null,
              source: 'WEB_FORM',
            },
          });
          await tx.applicationStatusHistory.create({
            data: {
              applicationId: app.id,
              fromStatus: null,
              toStatus: 'APPLIED',
              actorType: 'CANDIDATE',
            },
          });
          if (consent || prior?.whatsappConsent)
            await tx.candidateConsent.create({
              data: {
                candidateId: candidate.id,
                channel: 'WHATSAPP',
                granted: consent,
                source: 'APPLICATION_FORM',
                applicationId: app.id,
                ip: ip || null,
              },
            });
          const token = await statusToken(tx, app.id);
          await audit(
            tx,
            { candidateId: candidate.id, ip },
            {
              action: 'application.submit',
              entityType: 'Application',
              entityId: app.id,
              after: { circularId: circular.id, source: 'WEB_FORM' },
            },
          );
          await emit(
            tx,
            'application.received',
            { entityType: 'Application', entityId: app.id },
            eventPayload(candidate, circular, token, { appliedAt: app.appliedAt.toISOString() }),
          );
          return { applicationId: app.id, statusPath: `/status/${token}` };
        });
      } catch (err) {
        if (err.code === 'P2002') {
          // Two submissions at the same moment: the second one lands here and is treated as a duplicate.
          const known = await prisma.candidate.findUnique({ where: { email } });
          const existing =
            known &&
            (await prisma.application.findUnique({
              where: { circularId_candidateId: { circularId: circular.id, candidateId: known.id } },
            }));
          if (existing) await duplicate(circular, existing, known);
        }
        throw err;
      }
    },

    /** Same-NID flag for HR: other candidates holding the same national ID. Used by the application detail (H-06). */
    async sameNid(candidateId) {
      const c = await prisma.candidate.findUnique({
        where: { id: candidateId },
        select: { nidHash: true },
      });
      if (!c?.nidHash) return [];
      return prisma.candidate.findMany({
        where: { nidHash: c.nidHash, id: { not: candidateId } },
        select: { id: true, fullName: true },
      });
    },

    async status(token) {
      const app = await applicationOf(token);
      const sent = await rejectionSent(app);
      const base = {
        circularTitle: app.circular.title,
        company: await getSetting(prisma, 'company.name'),
      };
      if (app.status === 'WITHDRAWN')
        return {
          ...base,
          step: 'APPLIED',
          stepLabel: STEP_LABEL.APPLIED,
          canEdit: false,
          message: 'This application was withdrawn.',
        };
      if (app.status === 'REJECTED' && sent) {
        return {
          ...base,
          step: 'DECISION',
          stepLabel: STEP_LABEL.DECISION,
          canEdit: false,
          rejected: true,
          message: `Thank you for your interest in ${app.circular.title}. After careful consideration we will not be moving forward with your application. We wish you every success.`,
        };
      }
      const step = STEP_OF[app.status];
      return {
        ...base,
        step,
        stepLabel: STEP_LABEL[step],
        canEdit: canEdit(app),
        message: STEP_MESSAGE[step],
        appliedAt: app.appliedAt,
      };
    },

    /** The application as the candidate may edit it: sensitive values are never sent back. */
    async editView(token) {
      const app = await applicationOf(token);
      if (!canEdit(app))
        throw new AppError(
          'INVALID_STATE',
          'Your application is already being reviewed and can no longer be edited.',
        );
      const { token: uploadToken } = createUploadToken(secret, { scope: `application:${app.id}` });
      return {
        versionId: app.submission.versionId,
        snapshot: app.submission.version.snapshot,
        answers: app.submission.answers,
        revision: app.submission.revision,
        uploadToken,
        circularTitle: app.circular.title,
      };
    },

    async edit(token, { answers, revision, uploadTid, ip }) {
      const app = await applicationOf(token);
      if (!canEdit(app))
        throw new AppError(
          'INVALID_STATE',
          'Your application is already being reviewed and can no longer be edited.',
        );
      if (revision !== app.submission.revision)
        throw new AppError(
          'CONFLICT',
          'Your application changed in another window. Reload and try again.',
        );
      return prisma.$transaction(async (tx) => {
        const snapshot = app.submission.version.snapshot;
        // A sensitive value left out of the form stays as it was (it is never shown, so it cannot be pre-filled).
        const merged = { ...answers };
        if (app.submission.answersEnc) {
          const secrets = crypto.decryptJson(Buffer.from(app.submission.answersEnc).toString());
          for (const f of snapshot.fields.filter((x) => x.isSensitive))
            if (merged[f.key] === undefined && secrets[f.key] !== undefined)
              merged[f.key] = secrets[f.key];
        }
        const linked = await tx.formSubmissionFile.findMany({
          where: { submissionId: app.submissionId },
          select: { fileId: true },
        });
        const { systemValues: sys } = await submissions.edit(
          tx,
          { candidateId: app.candidateId, ip },
          app.submissionId,
          merged,
          { owner: { tokenId: uploadTid, allowedFileIds: linked.map((l) => l.fileId) } },
        );
        await tx.candidate.update({
          where: { id: app.candidateId },
          data: { ...candidateColumns(sys) },
        });
        await tx.application.update({
          where: { id: app.id },
          data: {
            cvFileId: sys['application.cv']?.[0] ?? app.cvFileId,
            expectedSalary: sys['application.expected_salary'] ?? null,
            version: { increment: 1 },
          },
        });
        await audit(
          tx,
          { candidateId: app.candidateId, ip },
          { action: 'application.candidate_edit', entityType: 'Application', entityId: app.id },
        );
        return { ok: true, revision: app.submission.revision + 1 };
      });
    },

    uploadScopeOf: (token) => token,
  };
}

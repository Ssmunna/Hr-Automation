import { AppError } from '../../lib/errors.js';
import { clock, dhakaStamp } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { createFileToken } from '../../lib/signedLink.js';
import { audit } from '../audit/audit.service.js';
import { check } from '../auth/policy.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';
import { createSchedulerService } from '../scheduler/scheduler.service.js';

const EDITABLE = ['DRAFT', 'RETURNED'];
const MARKED = ['DRAFT', 'RETURNED', 'SUBMITTED']; // an application in any of these batches is not in the queue
const PAGE = 20;
// Contact details and identity are not needed to judge a CV, so the sorting screen does not show them.
const HIDDEN_KEYS = new Set([
  'email',
  'phone',
  'father_name',
  'address',
  'nid',
  'cv',
  'full_name',
  'consent_whatsapp',
]);

export function createSortingService(deps) {
  const { prisma, env } = deps;
  const scheduler = createSchedulerService(deps);
  const isHr = (ctx) => check(ctx.access, 'application.sort').allowed;

  /** HR, or a sorter with an active assignment on this circular. Anyone else gets 404: they cannot see it exists. */
  async function loadSortable(tx, ctx, circularId) {
    const c = await tx.circular.findUnique({
      where: { id: circularId },
      select: {
        id: true,
        title: true,
        code: true,
        status: true,
        departmentId: true,
        shortlistAutoApproveHours: true,
      },
    });
    const assigned =
      c &&
      (await tx.circularAssignment.findFirst({
        where: { circularId, userId: ctx.userId, role: 'CV_SORTER', removedAt: null },
      }));
    if (!c || !(isHr(ctx) || assigned)) throw new AppError('NOT_FOUND', 'Circular not found');
    if (!['PUBLISHED', 'CLOSED'].includes(c.status))
      throw new AppError('INVALID_STATE', 'Sorting starts once the circular is published');
    return c;
  }

  const editableBatch = (tx, circularId) =>
    tx.shortlist.findFirst({ where: { circularId, status: { in: EDITABLE } } });
  const queueWhere = (circularId) => ({
    circularId,
    status: 'APPLIED',
    shortlistItems: { none: { shortlist: { status: { in: MARKED } } } },
  });

  async function ensureBatch(tx, circularId, userId) {
    // One sorter at a time creates the batch for a circular. (A unique-violation retry cannot work inside a Postgres
    // transaction, which is aborted by the error, so the batch is serialised with a lock instead.)
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sorting-batch:${circularId}`}))`;
    const existing = await editableBatch(tx, circularId);
    if (existing) return existing;
    const last = await tx.shortlist.findFirst({
      where: { circularId },
      orderBy: { batchNo: 'desc' },
      select: { batchNo: true },
    });
    return tx.shortlist.create({
      data: { circularId, batchNo: (last?.batchNo ?? 0) + 1, createdById: userId },
    });
  }

  const counts = async (tx, circularId, batch) => {
    const items = batch
      ? await tx.shortlistItem.groupBy({
          by: ['decision'],
          where: { shortlistId: batch.id },
          _count: true,
        })
      : [];
    const by = Object.fromEntries(items.map((i) => [i.decision, i._count]));
    return {
      toSort: await tx.application.count({ where: queueWhere(circularId) }),
      shortlisted: by.SHORTLIST ?? 0,
      notShortlisted: by.NOT_SHORTLIST ?? 0,
      onHold: by.HOLD ?? 0,
    };
  };

  const summary = (a, item) => ({
    id: a.id,
    candidateName: a.candidate.fullName,
    appliedAt: a.appliedAt,
    expectedSalary: a.expectedSalary?.toString() ?? null,
    experienceYears: a.submission?.answers?.experience_years ?? null,
    mark: item
      ? { decision: item.decision, note: item.note, decidedBy: item.decidedBy?.name ?? null }
      : null,
  });

  return {
    async overview(ctx, circularId, page = 1) {
      const c = await loadSortable(prisma, ctx, circularId);
      const batch = await editableBatch(prisma, circularId);
      const [queue, items] = await Promise.all([
        prisma.application.findMany({
          where: queueWhere(circularId),
          orderBy: { appliedAt: 'asc' },
          skip: (page - 1) * PAGE,
          take: PAGE,
          include: {
            candidate: { select: { fullName: true } },
            submission: { select: { answers: true } },
          },
        }),
        batch
          ? prisma.shortlistItem.findMany({
              where: { shortlistId: batch.id },
              orderBy: { decidedAt: 'desc' },
              include: {
                decidedBy: { select: { name: true } },
                application: {
                  include: {
                    candidate: { select: { fullName: true } },
                    submission: { select: { answers: true } },
                  },
                },
              },
            })
          : [],
      ]);
      const c2 = await counts(prisma, circularId, batch);
      return {
        circular: { id: c.id, title: c.title, code: c.code },
        batch: batch
          ? {
              id: batch.id,
              batchNo: batch.batchNo,
              status: batch.status,
              returnComment: batch.returnComment,
            }
          : null,
        counts: c2,
        queue: queue.map((a) => summary(a)),
        marked: items.map((i) => summary(i.application, i)),
        page,
        pageSize: PAGE,
        pages: Math.max(1, Math.ceil(c2.toSort / PAGE)),
      };
    },

    /** One application as the sorter sees it: the CV and the non-contact answers. */
    async detail(ctx, circularId, applicationId) {
      await loadSortable(prisma, ctx, circularId);
      const a = await prisma.application.findFirst({
        where: { id: applicationId, circularId },
        include: {
          candidate: { select: { fullName: true } },
          cvFile: true,
          submission: { include: { version: true } },
        },
      });
      if (!a) throw new AppError('NOT_FOUND', 'Application not found');
      const fields = a.submission.version.snapshot.fields.filter(
        (f) =>
          f.type !== 'SECTION' &&
          !f.isSensitive &&
          !f.systemKey?.startsWith('candidate.') &&
          !HIDDEN_KEYS.has(f.key) &&
          f.key in a.submission.answers,
      );
      return {
        ...summary(a),
        status: a.status,
        answers: fields.map((f) => ({
          key: f.key,
          label: f.label,
          type: f.type,
          value: a.submission.answers[f.key],
        })),
        cv: a.cvFile
          ? {
              name: a.cvFile.originalName,
              mimeType: a.cvFile.mimeType,
              url: `/api/v1/files/download?t=${createFileToken(env.SESSION_SECRET, { fileId: a.cvFile.id, userId: ctx.userId }).token}`,
            }
          : null,
      };
    },

    /** Marks an application in the circular's editable batch; the last mark wins and every change is audited. */
    mark: (ctx, circularId, applicationId, { decision, note }) =>
      prisma.$transaction(async (tx) => {
        await loadSortable(tx, ctx, circularId);
        if (decision !== 'SHORTLIST' && (!note || note.trim().length < 5))
          throw new AppError('VALIDATION_FAILED', 'Write a note of at least 5 characters', [
            { path: 'note', message: 'At least 5 characters' },
          ]);
        const app = await tx.application.findFirst({ where: { id: applicationId, circularId } });
        if (!app) throw new AppError('NOT_FOUND', 'Application not found');
        const batch = await ensureBatch(tx, circularId, ctx.userId);
        const existing = await tx.shortlistItem.findUnique({
          where: { shortlistId_applicationId: { shortlistId: batch.id, applicationId } },
        });
        // A held mark can be changed: the application leaves ON_HOLD first. Anything else that is not APPLIED is already moving on.
        if (app.status === 'ON_HOLD' && existing?.decision === 'HOLD')
          await transition(tx, ctx, applicationId, 'APPLIED', {
            from: ['ON_HOLD'],
            reason: 'Sorter changed the mark',
            data: { holdReason: null },
          });
        else if (app.status !== 'APPLIED')
          throw new AppError('INVALID_STATE', 'This application is no longer waiting to be sorted');
        else if (!existing) {
          const elsewhere = await tx.shortlistItem.findFirst({
            where: { applicationId, shortlist: { status: { in: MARKED }, id: { not: batch.id } } },
          });
          if (elsewhere)
            throw new AppError(
              'INVALID_STATE',
              'This application was already sorted and is waiting for approval',
            );
        }
        const cleanNote = decision === 'SHORTLIST' ? note?.trim() || null : note.trim();
        const item = existing
          ? await tx.shortlistItem.update({
              where: { id: existing.id },
              data: { decision, note: cleanNote, decidedById: ctx.userId, decidedAt: clock.now() },
            })
          : await tx.shortlistItem.create({
              data: {
                shortlistId: batch.id,
                applicationId,
                decision,
                note: cleanNote,
                decidedById: ctx.userId,
              },
            });
        if (decision === 'HOLD')
          await transition(tx, ctx, applicationId, 'ON_HOLD', {
            from: ['APPLIED'],
            reason: cleanNote,
            data: { holdReason: cleanNote },
          });
        // The first mark closes the candidate's edit window.
        if (!app.editableUntil)
          await tx.application.update({
            where: { id: applicationId },
            data: { editableUntil: clock.now() },
          });
        await audit(tx, ctx, {
          action: 'sorting.mark',
          entityType: 'Application',
          entityId: applicationId,
          before: existing
            ? { decision: existing.decision, note: existing.note, by: existing.decidedById }
            : null,
          after: { decision, note: cleanNote, shortlistId: batch.id },
          reason: cleanNote,
        });
        return {
          item: { id: item.id, decision: item.decision, note: item.note },
          status: decision === 'HOLD' ? 'ON_HOLD' : 'APPLIED',
          batch: { id: batch.id, batchNo: batch.batchNo },
          counts: await counts(tx, circularId, batch),
        };
      }),

    unmark: (ctx, circularId, applicationId) =>
      prisma.$transaction(async (tx) => {
        await loadSortable(tx, ctx, circularId);
        const batch = await editableBatch(tx, circularId);
        const item =
          batch &&
          (await tx.shortlistItem.findUnique({
            where: { shortlistId_applicationId: { shortlistId: batch.id, applicationId } },
          }));
        if (!item)
          throw new AppError(
            'INVALID_STATE',
            'This application is not marked in the batch you are editing',
          );
        if (item.decision === 'HOLD')
          await transition(tx, ctx, applicationId, 'APPLIED', {
            from: ['ON_HOLD'],
            reason: 'Sorter removed the hold mark',
            data: { holdReason: null },
          });
        await tx.shortlistItem.delete({ where: { id: item.id } });
        await audit(tx, ctx, {
          action: 'sorting.unmark',
          entityType: 'Application',
          entityId: applicationId,
          before: { decision: item.decision, note: item.note },
        });
        return { counts: await counts(tx, circularId, batch) };
      }),

    /** Sends the batch to HR and the CEO. Shortlisted candidates wait as SHORTLIST_PENDING; the rest stay APPLIED until approval. */
    submit: async (ctx, circularId) => {
      let autoAction = null;
      const result = await prisma.$transaction(async (tx) => {
        const c = await loadSortable(tx, ctx, circularId);
        const batch = await editableBatch(tx, circularId);
        const items = batch
          ? await tx.shortlistItem.findMany({ where: { shortlistId: batch.id } })
          : [];
        const shortlist = items.filter((i) => i.decision === 'SHORTLIST');
        const notShortlist = items.filter((i) => i.decision === 'NOT_SHORTLIST');
        if (!shortlist.length && !notShortlist.length)
          throw new AppError(
            'INVALID_STATE',
            'Mark at least one application as shortlisted or not shortlisted before you submit',
          );
        for (const i of shortlist)
          await transition(tx, ctx, i.applicationId, 'SHORTLIST_PENDING', {
            from: ['APPLIED'],
            meta: { shortlistId: batch.id },
          });
        // Automatic approval: if the circular has a time limit, the shortlist approves itself when it runs out.
        const hours = c.shortlistAutoApproveHours;
        const submittedAt = clock.now();
        const autoApproveAt = hours ? new Date(submittedAt.getTime() + hours * 3600 * 1000) : null;
        const updated = await tx.shortlist.update({
          where: { id: batch.id },
          data: {
            status: 'SUBMITTED',
            submittedById: ctx.userId,
            submittedAt,
            returnComment: null,
            version: { increment: 1 },
            autoApproveAt,
            autoApproveActionId: null,
          },
        });
        if (autoApproveAt) {
          autoAction = await scheduler.schedule(tx, {
            type: 'shortlist.auto_approve',
            entityType: 'Shortlist',
            entityId: batch.id,
            runAt: autoApproveAt,
            payload: { shortlistId: batch.id },
            idempotencyKey: `shortlist.auto_approve:${batch.id}:${updated.version}`,
            createdById: ctx.userId,
          });
          await tx.shortlist.update({
            where: { id: batch.id },
            data: { autoApproveActionId: autoAction.id },
          });
        }
        const approvers = await tx.user.findMany({
          where: {
            status: 'ACTIVE',
            roles: { some: { role: { key: { in: ['HR', 'CEO'] } }, departmentId: null } },
          },
          select: { id: true },
        });
        for (const u of approvers)
          await reminders.open(tx, {
            kind: 'shortlist.approve',
            entityType: 'Shortlist',
            entityId: batch.id,
            recipientUserId: u.id,
            title: `Approve shortlist: ${c.title}${autoApproveAt ? ` (approves itself ${dhakaStamp(autoApproveAt)} if nobody acts)` : ''}`,
            actionUrl: `/app/circulars/${circularId}/shortlist`,
          });
        const stillToSort = await tx.application.count({ where: queueWhere(circularId) });
        if (stillToSort === 0)
          await reminders.close(tx, {
            kind: 'applications.sort',
            entityType: 'Circular',
            entityId: circularId,
          });
        await audit(tx, ctx, {
          action: 'shortlist.submit',
          entityType: 'Shortlist',
          entityId: batch.id,
          after: { shortlisted: shortlist.length, notShortlisted: notShortlist.length, circularId },
        });
        await emit(
          tx,
          'shortlist.submitted',
          { entityType: 'Shortlist', entityId: batch.id },
          {
            title: c.title,
            code: c.code,
            shortlistedCount: shortlist.length,
            notShortlistedCount: notShortlist.length,
            autoApproveAt: autoApproveAt?.toISOString() ?? null,
            actionUrl: `/app/circulars/${circularId}/shortlist`,
          },
        );
        return {
          shortlist: { id: batch.id, batchNo: batch.batchNo, status: 'SUBMITTED' },
          shortlisted: shortlist.length,
          notShortlisted: notShortlist.length,
          onHold: items.length - shortlist.length - notShortlist.length,
          autoApproveAt,
        };
      });
      // After the commit; the scheduler's 5-minute reconcile repairs a failure here.
      if (autoAction) await scheduler.enqueue(autoAction).catch(() => {});
      return result;
    },
  };
}

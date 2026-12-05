import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { getSetting } from '../../lib/settings.js';
import { audit } from '../audit/audit.service.js';
import { check, departmentFilter } from '../auth/policy.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';
import { inviteToBook } from '../interviews/invitations.service.js';
import { createRejectionsService } from '../rejections/rejections.service.js';
import { createSchedulerService } from '../scheduler/scheduler.service.js';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** HR/CEO decide a submitted shortlist: approve (invite, reject) or return with a comment (H-09). */
export function createShortlistsService(deps) {
  const { prisma } = deps;
  const rejections = createRejectionsService(deps);
  const scheduler = createSchedulerService(deps);
  /** The automatic approval: SAF acts as itself, with no person behind it. */
  const SYSTEM_NAME = 'SAF (automatic approval)';

  /** Who may read a batch: approvers, people who see the circular's applications, and the circular's assigned sorters. */
  async function load(tx, ctx, id) {
    const s = await tx.shortlist.findUnique({
      where: { id },
      include: {
        circular: { include: { department: { select: { name: true } } } },
        decidedBy: { select: { name: true } },
      },
    });
    if (!s) throw new AppError('NOT_FOUND', 'Shortlist not found');
    if (ctx.system) return s; // the automatic approval needs no reading permission
    const mayApprove = check(ctx.access, 'shortlist.approve').allowed;
    const mayView = check(ctx.access, 'application.view', {
      departmentId: s.circular.departmentId,
    }).allowed;
    const sorter =
      !mayApprove &&
      !mayView &&
      (await tx.circularAssignment.findFirst({
        where: { circularId: s.circularId, userId: ctx.userId, role: 'CV_SORTER', removedAt: null },
      }));
    if (!mayApprove && !mayView && !sorter) throw new AppError('NOT_FOUND', 'Shortlist not found');
    return s;
  }

  async function warnings(tx, circularId, shortlisted) {
    const interviewers = await tx.circularAssignment.findMany({
      where: { circularId, role: 'INTERVIEWER', removedAt: null },
      select: { userId: true },
    });
    const [lead, windowDays] = await Promise.all([
      getSetting(tx, 'hiring.min_booking_lead_hours'),
      getSetting(tx, 'hiring.booking_window_days'),
    ]);
    const now = clock.now();
    const openSlots = interviewers.length
      ? await tx.interviewSlot.count({
          where: {
            ownerUserId: { in: interviewers.map((i) => i.userId) },
            round: 'FIRST',
            status: 'OPEN',
            OR: [{ circularId: null }, { circularId }],
            startsAt: {
              gte: new Date(now.getTime() + lead * HOUR_MS),
              lte: new Date(now.getTime() + windowDays * DAY_MS),
            },
          },
        })
      : 0;
    return {
      noInterviewer: interviewers.length === 0,
      slotShortage: interviewers.length > 0 && openSlots < shortlisted,
      openSlots,
      interviewerIds: interviewers.map((i) => i.userId),
    };
  }

  async function detail(ctx, id) {
    const s = await load(prisma, ctx, id);
    const items = await prisma.shortlistItem.findMany({
      where: { shortlistId: id },
      include: {
        decidedBy: { select: { name: true } },
        application: {
          select: {
            id: true,
            status: true,
            expectedSalary: true,
            candidate: { select: { fullName: true } },
          },
        },
      },
      orderBy: { decidedAt: 'asc' },
    });
    const row = (i) => ({
      applicationId: i.applicationId,
      candidateName: i.application.candidate.fullName,
      expectedSalary: i.application.expectedSalary?.toString() ?? null,
      sorterName: i.decidedBy.name,
      note: i.note,
      status: i.application.status,
    });
    const shortlisted = items.filter((i) => i.decision === 'SHORTLIST');
    const w = await warnings(prisma, s.circularId, shortlisted.length);
    return {
      id: s.id,
      batchNo: s.batchNo,
      status: s.status,
      version: s.version,
      circular: { id: s.circularId, title: s.circular.title, code: s.circular.code },
      submittedAt: s.submittedAt,
      // set only while the shortlist waits and the circular has automatic approval switched on
      autoApproveAt: s.status === 'SUBMITTED' ? s.autoApproveAt : null,
      decidedAt: s.decidedAt,
      decidedBy: decidedByName(s),
      returnComment: s.returnComment,
      shortlisted: shortlisted.map(row),
      notShortlisted: items.filter((i) => i.decision === 'NOT_SHORTLIST').map(row),
      onHold: items.filter((i) => i.decision === 'HOLD').map(row),
      warnings: {
        noInterviewer: w.noInterviewer,
        slotShortage: w.slotShortage,
        openSlots: w.openSlots,
      },
    };
  }

  async function listForCircular(ctx, circularId) {
    const c = await prisma.circular.findFirst({
      where: { id: circularId, ...departmentFilter(ctx.access, 'application.view') },
      select: { id: true },
    });
    const sorter = await prisma.circularAssignment.findFirst({
      where: { circularId, userId: ctx.userId, role: 'CV_SORTER', removedAt: null },
    });
    if (!c && !sorter && !check(ctx.access, 'shortlist.approve').allowed)
      throw new AppError('NOT_FOUND', 'Circular not found');
    const rows = await prisma.shortlist.findMany({
      where: { circularId },
      orderBy: { batchNo: 'desc' },
      include: { decidedBy: { select: { name: true } }, items: { select: { decision: true } } },
    });
    return rows.map((s) => ({
      id: s.id,
      batchNo: s.batchNo,
      status: s.status,
      submittedAt: s.submittedAt,
      autoApproveAt: s.status === 'SUBMITTED' ? s.autoApproveAt : null,
      decidedAt: s.decidedAt,
      decidedBy: decidedByName(s),
      counts: {
        shortlisted: s.items.filter((i) => i.decision === 'SHORTLIST').length,
        notShortlisted: s.items.filter((i) => i.decision === 'NOT_SHORTLIST').length,
        onHold: s.items.filter((i) => i.decision === 'HOLD').length,
      },
    }));
  }

  /** The person who decided, or SAF itself when the timer approved it. */
  const decidedByName = (s) =>
    s.decidedBy?.name ?? (s.status === 'APPROVED' && s.autoApproveActionId ? SYSTEM_NAME : null);

  const alreadyHandled = (s) =>
    new AppError(
      'INVALID_STATE',
      s.decidedBy
        ? `Already ${s.status === 'APPROVED' ? 'approved' : 'handled'} by ${s.decidedBy.name}`
        : 'This shortlist is not waiting for a decision',
      { status: s.status, decidedBy: decidedByName(s), decidedAt: s.decidedAt },
    );

  /** Locks the batch row so two approvers (or approve and return) cannot both act. */
  async function lockSubmitted(tx, ctx, id) {
    await tx.$executeRaw`SELECT id FROM shortlists WHERE id = ${id}::uuid FOR UPDATE`;
    const s = await load(tx, ctx, id);
    if (s.status !== 'SUBMITTED') throw alreadyHandled(s);
    return s;
  }

  const sorterIds = async (tx, circularId) =>
    (
      await tx.circularAssignment.findMany({
        where: { circularId, role: 'CV_SORTER', removedAt: null },
        select: { userId: true },
      })
    ).map((a) => a.userId);

  async function approve(ctx, id, { version }) {
    const actions = [];
    let autoActionId = null;
    const result = await prisma.$transaction(async (tx) => {
      const s = await lockSubmitted(tx, ctx, id);
      autoActionId = s.autoApproveActionId;
      if (version != null && version !== s.version)
        throw new AppError('CONFLICT', 'The shortlist changed. Reload and try again.');
      const items = await tx.shortlistItem.findMany({ where: { shortlistId: id } });
      const wantInvite = items.filter((i) => i.decision === 'SHORTLIST');
      const w = await warnings(tx, s.circularId, wantInvite.length);
      if (w.noInterviewer)
        throw new AppError(
          'INVALID_STATE',
          'Assign at least one interviewer to this circular before approving',
        );

      const invited = [];
      const rejected = [];
      const skipped = [];
      const loadApp = (applicationId) =>
        tx.application.findUnique({
          where: { id: applicationId },
          include: { candidate: true },
        });
      for (const i of wantInvite) {
        const app = await loadApp(i.applicationId);
        // Put on hold or withdrawn after the sorter submitted: leave it alone and tell the approver.
        if (app.status !== 'SHORTLIST_PENDING') {
          skipped.push({ applicationId: app.id, status: app.status });
          continue;
        }
        await transition(tx, ctx, app.id, 'INTERVIEW_INVITED', {
          from: ['SHORTLIST_PENDING'],
          meta: { shortlistId: id },
        });
        await inviteToBook(tx, ctx, {
          application: app,
          candidate: app.candidate,
          circular: s.circular,
        });
        invited.push(app.id);
      }
      for (const i of items.filter((x) => x.decision === 'NOT_SHORTLIST')) {
        const app = await loadApp(i.applicationId);
        if (app.status !== 'APPLIED') {
          skipped.push({ applicationId: app.id, status: app.status });
          continue;
        }
        const { action } = await rejections.reject(
          tx,
          ctx,
          app.id,
          'NOT_SHORTLISTED',
          i.note ?? 'Not shortlisted',
        );
        actions.push(action);
        rejected.push(app.id);
      }

      await tx.shortlist.update({
        where: { id },
        data: {
          status: 'APPROVED',
          decidedById: ctx.userId ?? null,
          onBehalfOfUserId: ctx.onBehalfOfUserId ?? null,
          decidedAt: clock.now(),
          version: { increment: 1 },
        },
      });
      await reminders.close(tx, {
        kind: 'shortlist.approve',
        entityType: 'Shortlist',
        entityId: id,
      });
      const decider = ctx.system
        ? { name: SYSTEM_NAME }
        : await tx.user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
      await audit(tx, ctx, {
        action: 'shortlist.approve',
        reason: ctx.system ? 'auto_approve' : undefined,
        entityType: 'Shortlist',
        entityId: id,
        after: { invited: invited.length, rejected: rejected.length, skipped: skipped.length },
      });
      await emit(
        tx,
        'shortlist.approved',
        { entityType: 'Shortlist', entityId: id },
        {
          title: s.circular.title,
          decidedByName: decider.name,
          invitedCount: invited.length,
          rejectedCount: rejected.length,
          actionUrl: `/app/circulars/${s.circularId}/shortlist`,
          sorterIds: await sorterIds(tx, s.circularId),
        },
      );
      if (w.slotShortage)
        await emit(
          tx,
          'slots.needed',
          { entityType: 'Shortlist', entityId: id },
          {
            title: s.circular.title,
            shortlistedCount: invited.length,
            openSlots: w.openSlots,
            panelUserIds: w.interviewerIds,
          },
        );
      return { shortlist: { id, status: 'APPROVED' }, invited, rejected, skipped };
    });
    await rejections.enqueue(actions);
    // A person got there first: the timer has nothing left to do.
    if (autoActionId && !ctx.system)
      await scheduler.cancelFor(ctx, autoActionId, 'The shortlist was decided by a person');
    return result;
  }

  /**
   * Approves a submitted shortlist nobody decided in time (scheduled action `shortlist.auto_approve`). Does nothing if a
   * person already approved or returned it. Needs an interviewer on the circular, like any approval.
   */
  async function autoApprove(id) {
    const s = await prisma.shortlist.findUnique({ where: { id }, select: { status: true } });
    if (!s || s.status !== 'SUBMITTED') return 'skipped';
    const result = await approve(
      { system: true, userId: null, requestId: `auto-${id.slice(0, 31)}` },
      id,
      {},
    );
    return result;
  }

  async function returnBatch(ctx, id, { comment }) {
    let autoActionId = null;
    const result = await prisma.$transaction(async (tx) => {
      const s = await lockSubmitted(tx, ctx, id);
      autoActionId = s.autoApproveActionId;
      const items = await tx.shortlistItem.findMany({
        where: { shortlistId: id, decision: 'SHORTLIST' },
      });
      for (const i of items) {
        const app = await tx.application.findUnique({ where: { id: i.applicationId } });
        if (app.status === 'SHORTLIST_PENDING')
          await transition(tx, ctx, app.id, 'APPLIED', {
            from: ['SHORTLIST_PENDING'],
            reason: 'Shortlist returned',
          });
      }
      await tx.shortlist.update({
        where: { id },
        data: {
          status: 'RETURNED',
          returnComment: comment,
          decidedById: ctx.userId,
          onBehalfOfUserId: ctx.onBehalfOfUserId ?? null,
          decidedAt: clock.now(),
          version: { increment: 1 },
        },
      });
      await reminders.close(tx, {
        kind: 'shortlist.approve',
        entityType: 'Shortlist',
        entityId: id,
      });
      const decider = await tx.user.findUnique({
        where: { id: ctx.userId },
        select: { name: true },
      });
      await audit(tx, ctx, {
        action: 'shortlist.return',
        entityType: 'Shortlist',
        entityId: id,
        after: { comment },
      });
      await emit(
        tx,
        'shortlist.returned',
        { entityType: 'Shortlist', entityId: id },
        {
          title: s.circular.title,
          decidedByName: decider.name,
          comment,
          actionUrl: `/app/circulars/${s.circularId}/sort`,
          sorterIds: await sorterIds(tx, s.circularId),
        },
      );
      return { id, status: 'RETURNED' };
    });
    if (autoActionId)
      await scheduler.cancelFor(ctx, autoActionId, 'The shortlist was returned by a person');
    return result;
  }

  return { detail, listForCircular, approve, return: returnBatch, autoApprove };
}

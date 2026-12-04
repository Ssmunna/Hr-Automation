import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { audit } from '../audit/audit.service.js';
import { can, check, departmentScope, hasAnywhere } from '../auth/policy.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';
import { inviteToBook } from './invitations.service.js';
import { createBookingService } from './booking.service.js';

const PAGE = 20;
const INVITED = { FIRST: 'INTERVIEW_INVITED', FINAL: 'FINAL_INVITED' };

/** Staff side of interviews: list, detail, panel, HR cancel and reschedule, no-show, re-invite (H-11b). */
export function createInterviewsService(deps) {
  const { prisma } = deps;
  const { core } = createBookingService(deps);

  // HR and the CEO see every interview; a supervisor those of their departments; anyone else only where they are on the panel.
  function visible(ctx) {
    const scope = departmentScope(ctx.access, 'application.view');
    if (scope === 'ALL') return {};
    const own = { panel: { some: { userId: ctx.userId } } };
    return scope.length
      ? { OR: [own, { application: { circular: { departmentId: { in: scope } } } }] }
      : own;
  }
  const sees = (ctx) => departmentScope(ctx.access, 'application.view') === 'ALL';

  const include = {
    application: {
      select: {
        id: true,
        status: true,
        circularId: true,
        candidate: { select: { fullName: true, email: true, phone: true } },
        circular: { select: { id: true, title: true, code: true, departmentId: true } },
      },
    },
    slot: { select: { ownerUserId: true } },
    officeLocation: { select: { name: true, address: true, mapUrl: true } },
    panel: {
      include: { user: { select: { id: true, name: true } } },
      orderBy: { addedAt: 'asc' },
    },
    feedback: { select: { reviewerUserId: true, submittedAt: true } },
  };

  async function load(ctx, id) {
    const i = await prisma.interview.findFirst({ where: { id, ...visible(ctx) }, include });
    if (!i) throw new AppError('NOT_FOUND', 'Interview not found');
    return i;
  }

  const progress = (i) => {
    const expected = i.panel.filter((m) => !m.excusedAt);
    return {
      submitted: expected.filter((m) => i.feedback.some((f) => f.reviewerUserId === m.userId))
        .length,
      expected: expected.length,
    };
  };

  /** HR and the CEO manage any interview; an interviewer only the ones on their own slots. */
  function mayManage(ctx, i) {
    return (
      hasAnywhere(ctx.access, 'interview.reschedule') &&
      (sees(ctx) || i.slot.ownerUserId === ctx.userId)
    );
  }
  const isHr = (ctx) => can(ctx.access, 'slot.manage_any');

  async function list(ctx, { tab = 'upcoming', circularId, round, page = 1 }) {
    const now = clock.now();
    const where = {
      ...visible(ctx),
      ...(circularId ? { application: { circularId } } : {}),
      ...(round ? { round } : {}),
      ...(tab === 'upcoming'
        ? { status: 'BOOKED', endsAt: { gte: now } }
        : tab === 'needs-feedback'
          ? {
              round: 'FIRST',
              routedAt: null,
              OR: [{ status: 'COMPLETED' }, { status: 'BOOKED', startsAt: { lte: now } }],
            }
          : { OR: [{ status: { not: 'BOOKED' } }, { endsAt: { lt: now } }] }),
    };
    const [rows, total] = await Promise.all([
      prisma.interview.findMany({
        where,
        include,
        orderBy: { startsAt: tab === 'upcoming' ? 'asc' : 'desc' },
        skip: (page - 1) * PAGE,
        take: PAGE,
      }),
      prisma.interview.count({ where }),
    ]);
    return {
      data: rows.map((i) => ({
        id: i.id,
        candidateName: i.application.candidate.fullName,
        circular: { id: i.application.circular.id, title: i.application.circular.title },
        round: i.round,
        startsAt: i.startsAt,
        endsAt: i.endsAt,
        mode: i.mode,
        status: i.status,
        panel: i.panel.map((m) => ({ userId: m.userId, name: m.user.name, role: m.role })),
        feedback: progress(i),
      })),
      meta: { page, pageSize: PAGE, total },
    };
  }

  async function detail(ctx, id) {
    const i = await load(ctx, id);
    const mine = i.panel.some((m) => m.userId === ctx.userId);
    const live = i.status === 'BOOKED';
    const rejection =
      i.routingOutcome === 'NONE_LIKE'
        ? await prisma.application.findUnique({
            where: { id: i.applicationId },
            select: { rejectionActionId: true },
          })
        : null;
    const rejectionEmailAt = rejection?.rejectionActionId
      ? (
          await prisma.scheduledAction.findUnique({
            where: { id: rejection.rejectionActionId },
            select: { runAt: true },
          })
        )?.runAt
      : null;
    const started = i.startsAt <= clock.now();
    return {
      id: i.id,
      round: i.round,
      status: i.status,
      startsAt: i.startsAt,
      endsAt: i.endsAt,
      mode: i.mode,
      meetingUrl: i.meetingUrl,
      location: i.officeLocation,
      cancelReason: i.cancelReason,
      application: {
        id: i.application.id,
        status: i.application.status,
        candidateName: i.application.candidate.fullName,
        email: i.application.candidate.email,
        phone: i.application.candidate.phone,
        circular: { id: i.application.circular.id, title: i.application.circular.title },
      },
      panel: i.panel.map((m) => ({
        userId: m.userId,
        name: m.user.name,
        role: m.role,
        excused: Boolean(m.excusedAt),
        feedbackSubmitted: i.feedback.some((f) => f.reviewerUserId === m.userId),
        excusedReason: m.excusedReason ?? null,
      })),
      feedback: progress(i),
      routing: i.routingOutcome
        ? { outcome: i.routingOutcome, routedAt: i.routedAt, rejectionEmailAt }
        : null,
      canGiveFeedback:
        mine && i.round === 'FIRST' && ['BOOKED', 'COMPLETED'].includes(i.status) && started,
      actions: {
        reschedule: live && mayManage(ctx, i),
        cancel: live && mayManage(ctx, i),
        noShow:
          ['BOOKED', 'COMPLETED'].includes(i.status) &&
          started &&
          !i.routedAt &&
          (isHr(ctx) || i.slot.ownerUserId === ctx.userId),
        manageFeedback: isHr(ctx) && !i.routedAt && i.round === 'FIRST',
        addPanel:
          live &&
          i.round === 'FIRST' &&
          check(ctx.access, 'circular.assign', {
            departmentId: i.application.circular.departmentId,
          }).allowed,
      },
    };
  }

  /** Locks the invitation and returns the live interview for an HR change. */
  async function lockLive(tx, ctx, interviewId, { needBooked = true } = {}) {
    const i = await tx.interview.findUnique({
      where: { id: interviewId },
      include: {
        slot: { include: { officeLocation: true } },
        officeLocation: true,
        application: { select: { circularId: true } },
      },
    });
    if (!i) throw new AppError('NOT_FOUND', 'Interview not found');
    const invitation = await core.lock(tx, i.invitationId);
    const fresh = await tx.interview.findUniqueOrThrow({
      where: { id: interviewId },
      include: { slot: { include: { officeLocation: true } }, officeLocation: true },
    });
    if (needBooked && fresh.status !== 'BOOKED')
      throw new AppError('INVALID_STATE', `This interview is ${fresh.status.toLowerCase()}`);
    return { interview: fresh, invitation };
  }

  async function guard(ctx, id) {
    const i = await load(ctx, id);
    if (!mayManage(ctx, i)) throw new AppError('FORBIDDEN', 'You cannot change this interview');
    return i;
  }

  /** Open slots HR may move this interview to (no lead time; same round and assigned owners). */
  async function slotsFor(ctx, id) {
    const i = await guard(ctx, id);
    const invitation = await core.lock(prisma, i.invitationId);
    return core.listSlots(prisma, invitation, { relaxed: true });
  }

  async function cancel(ctx, id, { reason }) {
    await guard(ctx, id);
    const cancelled = await prisma.$transaction(async (tx) => {
      const { interview, invitation } = await lockLive(tx, ctx, id);
      return core.cancelCore(tx, ctx, invitation, interview, { reason, by: 'hr' });
    });
    await core.cancelComplete(cancelled);
    return { id: cancelled, status: 'CANCELLED' };
  }

  async function reschedule(ctx, id, { slotId, reason }) {
    await guard(ctx, id);
    const out = await prisma.$transaction(async (tx) => {
      const { interview, invitation } = await lockLive(tx, ctx, id);
      const moved = await core.rescheduleCore(tx, ctx, invitation, interview, slotId, {
        by: 'hr',
        relaxed: true,
      });
      await audit(tx, ctx, {
        action: 'interview.reschedule_reason',
        entityType: 'Interview',
        entityId: moved.interview.id,
        reason,
      });
      return moved;
    });
    await core.cancelComplete(out.oldId);
    if (deps.queues) await core.scheduler.enqueue(out.action);
    return { id: out.interview.id, status: 'BOOKED', startsAt: out.interview.startsAt };
  }

  async function noShow(ctx, id) {
    const i = await load(ctx, id);
    if (!(isHr(ctx) || i.slot.ownerUserId === ctx.userId))
      throw new AppError('FORBIDDEN', 'Only HR or the slot owner can mark a no-show');
    await prisma.$transaction(async (tx) => {
      const { interview } = await lockLive(tx, ctx, id, { needBooked: false });
      if (!['BOOKED', 'COMPLETED'].includes(interview.status))
        throw new AppError('INVALID_STATE', `This interview is ${interview.status.toLowerCase()}`);
      if (interview.startsAt > clock.now())
        throw new AppError('INVALID_STATE', 'The interview has not started yet');
      if (interview.routedAt)
        throw new AppError('INVALID_STATE', 'Feedback already decided what happens next');
      const now = clock.now();
      await tx.interview.update({
        where: { id },
        data: { status: 'NO_SHOW', noShowAt: now, noShowById: ctx.userId },
      });
      const day = new Date(now.getTime() + 6 * 3600_000).toISOString().slice(0, 10);
      const app = await tx.application.findUniqueOrThrow({
        where: { id: interview.applicationId },
        include: { candidate: true, circular: true },
      });
      const reason = `No-show on ${new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
      await transition(tx, ctx, app.id, 'ON_HOLD', {
        from: ['INTERVIEW_BOOKED', 'INTERVIEWED', 'FINAL_BOOKED', 'CEO_DECISION_PENDING'],
        reason,
        data: { holdReason: reason },
      });
      await reminders.close(tx, { kind: 'feedback.submit', entityType: 'Interview', entityId: id });
      const hr = await tx.user.findMany({
        where: { status: 'ACTIVE', roles: { some: { role: { key: 'HR' }, departmentId: null } } },
        select: { id: true },
      });
      for (const u of hr)
        await reminders.open(tx, {
          kind: 'noshow.decide',
          entityType: 'Application',
          entityId: app.id,
          recipientUserId: u.id,
          title: `No-show: ${app.candidate.fullName} (${app.circular.title}). Re-invite or reject?`,
          actionUrl: `/app/applications/${app.id}`,
        });
      await audit(tx, ctx, { action: 'interview.no_show', entityType: 'Interview', entityId: id });
    });
    await core.cancelComplete(id);
    return { id, status: 'NO_SHOW' };
  }

  async function addPanel(ctx, id, { userId }) {
    const i = await load(ctx, id);
    if (
      !check(ctx.access, 'circular.assign', { departmentId: i.application.circular.departmentId })
        .allowed
    )
      throw new AppError('FORBIDDEN', 'You cannot change this panel');
    if (i.status !== 'BOOKED' || i.round !== 'FIRST')
      throw new AppError('INVALID_STATE', 'The panel can only change on a booked first interview');
    const assigned = await prisma.circularAssignment.findFirst({
      where: {
        circularId: i.application.circularId,
        userId,
        role: 'INTERVIEWER',
        removedAt: null,
        user: { status: 'ACTIVE' },
      },
    });
    if (!assigned)
      throw new AppError(
        'VALIDATION_FAILED',
        'Only interviewers assigned to this circular can join',
        [{ path: 'userId', message: 'Not an assigned interviewer' }],
      );
    if (i.panel.some((m) => m.userId === userId))
      throw new AppError('CONFLICT', 'Already on the panel');
    const clash = await prisma.interviewSlot.findFirst({
      where: {
        ownerUserId: userId,
        status: { not: 'CANCELLED' },
        startsAt: { lt: i.endsAt },
        endsAt: { gt: i.startsAt },
      },
    });
    await prisma.$transaction(async (tx) => {
      await tx.interviewPanelMember.create({
        data: { interviewId: id, userId, role: 'PANEL', addedById: ctx.userId },
      });
      await audit(tx, ctx, {
        action: 'interview.panel_add',
        entityType: 'Interview',
        entityId: id,
        after: { userId },
      });
      await emit(
        tx,
        'interview.panel_booked',
        { entityType: 'Application', entityId: i.applicationId },
        {
          candidate: { name: i.application.candidate.fullName },
          circularTitle: i.application.circular.title,
          invitationId: i.invitationId,
          round: i.round,
          startsAt: i.startsAt.toISOString(),
          endsAt: i.endsAt.toISOString(),
          mode: i.mode,
          meetingUrl: i.meetingUrl,
          locationName: i.officeLocation?.name ?? null,
          locationAddress: i.officeLocation?.address ?? null,
          locationMapUrl: i.officeLocation?.mapUrl ?? null,
          actionUrl: `/app/interviews/${id}`,
          discriminator: `${id}:${userId}`,
          panelUserIds: [userId],
        },
      );
    });
    return {
      ...(await detail(ctx, id)),
      warnings: clash ? ['This person has their own slot at that time'] : [],
    };
  }

  /** HR gives a candidate a new booking link for a round: after a no-show, or when the first link expired. */
  async function reinvite(ctx, applicationId, { round, reason }) {
    const out = await prisma.$transaction(async (tx) => {
      const app = await tx.application.findUnique({
        where: { id: applicationId },
        include: { candidate: true, circular: { include: { department: true } } },
      });
      if (!app) throw new AppError('NOT_FOUND', 'Application not found');
      if (!['ON_HOLD', INVITED[round]].includes(app.status))
        throw new AppError('INVALID_STATE', `The application is ${app.status}`);
      await tx.$executeRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
      const old = await tx.interviewInvitation.findMany({
        where: { applicationId, round, status: { in: ['OPEN', 'BOOKED', 'EXPIRED'] } },
      });
      const live = await tx.interview.findFirst({
        where: { applicationId, round, status: 'BOOKED' },
      });
      if (live) throw new AppError('INVALID_STATE', 'There is a booked interview already');
      await tx.interviewInvitation.updateMany({
        where: { id: { in: old.map((o) => o.id) } },
        data: { status: 'REVOKED' },
      });
      await tx.actionToken.updateMany({
        where: { id: { in: old.map((o) => o.tokenId).filter(Boolean) }, revokedAt: null },
        data: { revokedAt: clock.now() },
      });
      if (app.status === 'ON_HOLD')
        await transition(tx, ctx, applicationId, INVITED[round], {
          from: ['ON_HOLD'],
          reason: `Re-invited: ${reason}`,
          data: { holdReason: null },
        });
      const { invitation } = await inviteToBook(tx, ctx, {
        application: app,
        candidate: app.candidate,
        circular: app.circular,
        round,
      });
      await reminders.close(tx, {
        kind: 'noshow.decide',
        entityType: 'Application',
        entityId: applicationId,
      });
      await audit(tx, ctx, {
        action: 'application.reinvite',
        entityType: 'Application',
        entityId: applicationId,
        after: { round },
        reason,
      });
      return invitation;
    });
    return { invitationId: out.id, expiresAt: out.expiresAt };
  }

  return { list, detail, slotsFor, cancel, reschedule, noShow, addPanel, reinvite };
}

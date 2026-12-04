import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { getSetting } from '../../lib/settings.js';
import { issueToken, sha256 } from '../../lib/tokens.js';
import { buildIcs } from '../../lib/ics.js';
import { audit } from '../audit/audit.service.js';
import { transition } from '../applications/transitions.js';
import { createSchedulerService } from '../scheduler/scheduler.service.js';

const HOUR_MS = 3600 * 1000;
const ROUND_STATUS = {
  FIRST: { invited: 'INTERVIEW_INVITED', booked: 'INTERVIEW_BOOKED' },
  FINAL: { invited: 'FINAL_INVITED', booked: 'FINAL_BOOKED' },
};

const slotView = (s) => ({
  id: s.id,
  ownerName: s.owner?.name ?? null,
  startsAt: s.startsAt,
  endsAt: s.endsAt,
  mode: s.mode,
  locationName: s.officeLocation?.name ?? null,
  locationAddress: s.officeLocation?.address ?? null,
  mapUrl: s.officeLocation?.mapUrl ?? null,
});

/**
 * The candidate side of interviews: the booking page, atomic booking, change and cancel (H-11).
 * Everything is scoped by the INTERVIEW_BOOKING token in the link. No session.
 */
export function createBookingService(deps) {
  const { prisma } = deps;
  const scheduler = createSchedulerService(deps);

  async function resolve(db, raw) {
    const t = await db.actionToken.findUnique({ where: { tokenHash: sha256(String(raw ?? '')) } });
    const invalid = new AppError('TOKEN_INVALID', 'This link is not valid any more');
    if (!t || t.purpose !== 'INTERVIEW_BOOKING' || t.revokedAt || t.expiresAt <= clock.now())
      throw invalid;
    const invitation = await db.interviewInvitation.findUnique({
      where: { id: t.subjectId },
      include: {
        application: {
          include: { candidate: true, circular: { include: { department: true } } },
        },
      },
    });
    if (!invitation || !['OPEN', 'BOOKED'].includes(invitation.status)) throw invalid;
    return invitation;
  }

  /** Slots this invitation may book: right round, assigned owners, far enough ahead, before the link expires. */
  /** `relaxed` (HR acting for the candidate): any open slot from now on, no lead time and no link expiry. */
  async function openSlots(db, invitation, { relaxed = false } = {}) {
    const circular = invitation.application.circular;
    const lead = await getSetting(db, 'hiring.min_booking_lead_hours');
    const owners =
      invitation.round === 'FIRST'
        ? (
            await db.circularAssignment.findMany({
              where: { circularId: circular.id, role: 'INTERVIEWER', removedAt: null },
              select: { userId: true },
            })
          ).map((a) => a.userId)
        : (
            await db.userRole.findMany({
              where: { role: { key: 'CEO' }, user: { status: 'ACTIVE' } },
              select: { userId: true },
            })
          ).map((r) => r.userId);
    return {
      where: {
        status: 'OPEN',
        round: invitation.round,
        ownerUserId: { in: owners },
        OR: [{ circularId: null }, { circularId: circular.id }],
        startsAt: relaxed
          ? { gte: clock.now() }
          : {
              gte: new Date(clock.now().getTime() + lead * HOUR_MS),
              lte: invitation.expiresAt,
            },
      },
    };
  }
  const listSlots = async (db, invitation, opts) =>
    (
      await db.interviewSlot.findMany({
        ...(await openSlots(db, invitation, opts)),
        include: { officeLocation: true, owner: { select: { name: true } } },
        orderBy: { startsAt: 'asc' },
        take: 200,
      })
    ).map((row) => {
      const v = slotView(row);
      if (!opts?.relaxed) delete v.ownerName; // candidates never see who the interviewer is
      return v;
    });

  const liveInterview = (db, invitationId) =>
    db.interview.findFirst({
      where: { invitationId, status: 'BOOKED' },
      include: { slot: { include: { officeLocation: true } }, officeLocation: true },
    });

  const bookingView = (i) => ({
    interviewId: i.id,
    startsAt: i.startsAt,
    endsAt: i.endsAt,
    mode: i.mode,
    locationName: i.officeLocation?.name ?? null,
    locationAddress: i.officeLocation?.address ?? null,
    mapUrl: i.officeLocation?.mapUrl ?? null,
    meetingUrl: i.meetingUrl,
  });

  async function view(raw) {
    const invitation = await resolve(prisma, raw);
    const { application } = invitation;
    const [cutoff, email] = await Promise.all([
      getSetting(prisma, 'hiring.reschedule_cutoff_hours'),
      getSetting(prisma, 'company.contact_email'),
    ]);
    const live = invitation.status === 'BOOKED' ? await liveInterview(prisma, invitation.id) : null;
    return {
      candidateName: application.candidate.fullName,
      circularTitle: application.circular.title,
      round: invitation.round,
      expiresAt: invitation.expiresAt,
      booking: live ? bookingView(live) : null,
      canChange: live ? live.startsAt.getTime() - clock.now().getTime() >= cutoff * HOUR_MS : false,
      changeCutoffHours: cutoff,
      contact: { email },
      slots: await listSlots(prisma, invitation),
    };
  }

  /** Locks the invitation row so two tabs of the same candidate cannot both act. */
  async function lock(tx, raw) {
    const peek = await resolve(tx, raw);
    await tx.$executeRaw`SELECT id FROM interview_invitations WHERE id = ${peek.id}::uuid FOR UPDATE`;
    return resolve(tx, raw);
  }

  async function lockInvitation(tx, invitationId) {
    await tx.$executeRaw`SELECT id FROM interview_invitations WHERE id = ${invitationId}::uuid FOR UPDATE`;
    const invitation = await tx.interviewInvitation.findUniqueOrThrow({
      where: { id: invitationId },
      include: {
        application: {
          include: { candidate: true, circular: { include: { department: true } } },
        },
      },
    });
    return invitation;
  }

  async function taken(tx, invitation) {
    return new AppError('CONFLICT', 'That time was just taken. Please pick another.', {
      reason: 'SLOT_TAKEN',
      slots: await listSlots(tx, invitation),
    });
  }

  /** Marks the slot BOOKED only if it is still open and still bookable by this invitation. */
  async function claimSlot(tx, invitation, slotId, opts) {
    const eligible = await tx.interviewSlot.findFirst({
      where: { id: slotId, ...(await openSlots(tx, invitation, opts)).where },
      include: { officeLocation: true },
    });
    if (!eligible) throw await taken(tx, invitation);
    const { count } = await tx.interviewSlot.updateMany({
      where: { id: slotId, status: 'OPEN' },
      data: { status: 'BOOKED' },
    });
    if (count === 0) throw await taken(tx, invitation);
    return eligible;
  }

  async function createInterview(tx, invitation, slot, { replacesInterviewId } = {}) {
    const { application } = invitation;
    const interview = await tx.interview.create({
      data: {
        applicationId: application.id,
        invitationId: invitation.id,
        slotId: slot.id,
        round: invitation.round,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        mode: slot.mode,
        officeLocationId: slot.officeLocationId,
        meetingUrl: slot.meetingUrl,
        replacesInterviewId: replacesInterviewId ?? null,
      },
    });
    const panel = [{ userId: slot.ownerUserId, role: 'OWNER' }];
    if (invitation.round === 'FIRST' && application.circular.isTechRole) {
      const reviewers = await tx.circularAssignment.findMany({
        where: { circularId: application.circularId, role: 'TECH_REVIEWER', removedAt: null },
        select: { userId: true },
      });
      for (const r of reviewers)
        if (!panel.some((p) => p.userId === r.userId))
          panel.push({ userId: r.userId, role: 'TECH_REVIEWER' });
    }
    await tx.interviewPanelMember.createMany({
      data: panel.map((p) => ({ interviewId: interview.id, ...p })),
    });
    return { interview, panelUserIds: panel.map((p) => p.userId) };
  }

  const scheduleComplete = (tx, interview) =>
    scheduler.schedule(tx, {
      type: 'interview.complete',
      entityType: 'Interview',
      entityId: interview.id,
      runAt: interview.endsAt,
      payload: { interviewId: interview.id },
      idempotencyKey: `interview.complete:${interview.id}`,
    });

  async function cancelComplete(interviewId) {
    const a = await prisma.scheduledAction.findUnique({
      where: { idempotencyKey: `interview.complete:${interviewId}` },
    });
    if (a) await scheduler.cancelFor({}, a.id, 'Interview changed');
  }

  async function sequenceOf(tx, invitationId) {
    return Math.max((await tx.interview.count({ where: { invitationId } })) - 1, 0);
  }

  function payloadOf(invitation, interview, slot, extra = {}) {
    const { candidate, circular } = invitation.application;
    const place = slot.officeLocation ?? {};
    return {
      candidate: {
        id: candidate.id,
        name: candidate.fullName,
        email: candidate.email,
        phone: candidate.phone,
        whatsappConsent: candidate.whatsappConsent,
      },
      circularTitle: circular.title,
      invitationId: invitation.id,
      round: invitation.round,
      startsAt: interview.startsAt.toISOString(),
      endsAt: interview.endsAt.toISOString(),
      mode: interview.mode,
      meetingUrl: interview.meetingUrl,
      locationName: place.name ?? null,
      locationAddress: place.address ?? null,
      locationMapUrl: place.mapUrl ?? null,
      actionUrl: `/app/interviews/${interview.id}`,
      discriminator: interview.id,
      ...extra,
    };
  }

  const candidateCtx = (invitation) => ({
    actorType: 'CANDIDATE',
    candidateId: invitation.application.candidateId,
  });

  async function book(raw, slotId) {
    let action;
    const out = await prisma.$transaction(async (tx) => {
      const invitation = await lock(tx, raw);
      if (invitation.status === 'BOOKED')
        throw new AppError('INVALID_STATE', 'You have already booked a time');
      const ctx = candidateCtx(invitation);
      const slot = await claimSlot(tx, invitation, slotId);
      const { interview, panelUserIds } = await createInterview(tx, invitation, slot);
      await tx.interviewInvitation.update({
        where: { id: invitation.id },
        data: { status: 'BOOKED', bookedAt: clock.now() },
      });
      await transition(tx, ctx, invitation.applicationId, ROUND_STATUS[invitation.round].booked, {
        from: [ROUND_STATUS[invitation.round].invited],
        meta: { interviewId: interview.id },
      });
      action = await scheduleComplete(tx, interview);
      await audit(tx, ctx, {
        action: 'interview.book',
        entityType: 'Interview',
        entityId: interview.id,
        after: { slotId, startsAt: interview.startsAt },
      });
      const base = payloadOf(invitation, interview, slot, {
        sequence: await sequenceOf(tx, invitation.id),
      });
      const target = { entityType: 'Application', entityId: invitation.applicationId };
      await emit(tx, 'interview.booked', target, { ...base, token: raw });
      await emit(tx, 'interview.panel_booked', target, { ...base, panelUserIds });
      return { interview, slot };
    });
    if (deps.queues) await scheduler.enqueue(action);
    return {
      interview: bookingView({ ...out.interview, officeLocation: out.slot.officeLocation }),
      icsUrl: `/api/v1/public/book/${raw}/ics`,
      manageUrl: `/book/${raw}/manage`,
    };
  }

  async function assertChangeable(tx, invitation) {
    const live = await liveInterview(tx, invitation.id);
    if (invitation.status !== 'BOOKED' || !live)
      throw new AppError('INVALID_STATE', 'There is no booking to change');
    const cutoff = await getSetting(tx, 'hiring.reschedule_cutoff_hours');
    if (live.startsAt.getTime() - clock.now().getTime() < cutoff * HOUR_MS)
      throw new AppError(
        'INVALID_STATE',
        `Changes close ${cutoff} hours before the interview. Please contact HR.`,
      );
    return live;
  }

  /** New booking link for the candidate when HR acts for them (the old link only exists as a hash). */
  async function freshToken(tx, invitation, live) {
    const until = Math.max(invitation.expiresAt.getTime(), live.startsAt.getTime() + 24 * HOUR_MS);
    const raw = await issueToken(tx, {
      purpose: 'INTERVIEW_BOOKING',
      subjectType: 'INVITATION',
      subjectId: invitation.id,
      ttlMs: until - clock.now().getTime(),
      maxUses: 0,
    });
    const row = await tx.actionToken.findFirstOrThrow({
      where: { tokenHash: sha256(raw) },
      select: { id: true },
    });
    await tx.interviewInvitation.update({
      where: { id: invitation.id },
      data: { tokenId: row.id },
    });
    return raw;
  }

  /**
   * Cancels the live interview of a locked invitation: slot and invitation open again, the application goes back to
   * "invited", the panel is told (and the candidate, when HR cancelled). Returns the interview id.
   */
  async function cancelCore(tx, ctx, invitation, live, { reason, by }) {
    const label = by === 'candidate' ? 'Cancelled by candidate' : 'Cancelled by HR';
    const why = reason?.trim() || label;
    const panel = await tx.interviewPanelMember.findMany({
      where: { interviewId: live.id },
      select: { userId: true },
    });
    await tx.interview.update({
      where: { id: live.id },
      data: { status: 'CANCELLED', cancelledAt: clock.now(), cancelReason: why },
    });
    await tx.interviewSlot.updateMany({
      where: { id: live.slotId, status: 'BOOKED' },
      data: { status: 'OPEN' },
    });
    await tx.interviewInvitation.update({
      where: { id: invitation.id },
      data: { status: 'OPEN', bookedAt: null },
    });
    await transition(tx, ctx, invitation.applicationId, ROUND_STATUS[invitation.round].invited, {
      from: [ROUND_STATUS[invitation.round].booked],
      reason: label,
    });
    await audit(tx, ctx, {
      action: 'interview.cancel',
      entityType: 'Interview',
      entityId: live.id,
      reason: why,
    });
    const base = payloadOf(invitation, live, live.slot, {
      sequence: await sequenceOf(tx, invitation.id),
      cancelledBy: by === 'candidate' ? 'the candidate' : 'HR',
      reason: why,
    });
    const target = { entityType: 'Application', entityId: invitation.applicationId };
    await emit(tx, 'interview.panel_cancelled', target, {
      ...base,
      panelUserIds: panel.map((p) => p.userId),
    });
    if (by !== 'candidate') await emit(tx, 'interview.cancelled', target, base);
    return live.id;
  }

  /** Moves a locked invitation's live interview to another open slot; the old one becomes RESCHEDULED. */
  async function rescheduleCore(tx, ctx, invitation, live, slotId, { token, by, relaxed }) {
    const slot = await claimSlot(tx, invitation, slotId, { relaxed });
    await tx.interview.update({
      where: { id: live.id },
      data: {
        status: 'RESCHEDULED',
        cancelledAt: clock.now(),
        cancelReason: by === 'candidate' ? 'Rescheduled by candidate' : 'Rescheduled by HR',
      },
    });
    await tx.interviewSlot.updateMany({
      where: { id: live.slotId, status: 'BOOKED' },
      data: { status: 'OPEN' },
    });
    const { interview, panelUserIds } = await createInterview(tx, invitation, slot, {
      replacesInterviewId: live.id,
    });
    const action = await scheduleComplete(tx, interview);
    await audit(tx, ctx, {
      action: 'interview.reschedule',
      entityType: 'Interview',
      entityId: interview.id,
      before: { startsAt: live.startsAt },
      after: { startsAt: interview.startsAt, replaces: live.id },
    });
    const base = payloadOf(invitation, interview, slot, {
      sequence: await sequenceOf(tx, invitation.id),
      previousStartsAt: live.startsAt.toISOString(),
    });
    const target = { entityType: 'Application', entityId: invitation.applicationId };
    await emit(tx, 'interview.rescheduled', target, {
      ...base,
      token: token ?? (await freshToken(tx, invitation, interview)),
    });
    await emit(tx, 'interview.panel_rescheduled', target, { ...base, panelUserIds });
    return { interview, slot, action, oldId: live.id };
  }

  async function cancel(raw, { reason } = {}) {
    const cancelledId = await prisma.$transaction(async (tx) => {
      const invitation = await lock(tx, raw);
      const live = await assertChangeable(tx, invitation);
      return cancelCore(tx, candidateCtx(invitation), invitation, live, {
        reason,
        by: 'candidate',
      });
    });
    // Outside the transaction: a missed cancel is harmless, the handler re-checks the status.
    await cancelComplete(cancelledId);
    return { cancelled: true };
  }

  async function reschedule(raw, slotId) {
    const out = await prisma.$transaction(async (tx) => {
      const invitation = await lock(tx, raw);
      const live = await assertChangeable(tx, invitation);
      return rescheduleCore(tx, candidateCtx(invitation), invitation, live, slotId, {
        token: raw,
        by: 'candidate',
      });
    });
    await cancelComplete(out.oldId);
    if (deps.queues) await scheduler.enqueue(out.action);
    return {
      interview: bookingView({ ...out.interview, officeLocation: out.slot.officeLocation }),
      icsUrl: `/api/v1/public/book/${raw}/ics`,
      manageUrl: `/book/${raw}/manage`,
    };
  }

  async function ics(raw) {
    const invitation = await resolve(prisma, raw);
    const live = await liveInterview(prisma, invitation.id);
    if (!live) throw new AppError('NOT_FOUND', 'There is no booking');
    return buildIcs({
      uid: invitation.id,
      sequence: await sequenceOf(prisma, invitation.id),
      startsAt: live.startsAt,
      endsAt: live.endsAt,
      summary: `Interview: ${invitation.application.circular.title}`,
      location:
        live.mode === 'ONLINE'
          ? live.meetingUrl
          : [live.officeLocation?.name, live.officeLocation?.address].filter(Boolean).join(', '),
      url: live.mode === 'ONLINE' ? live.meetingUrl : live.officeLocation?.mapUrl,
    });
  }

  return {
    view,
    book,
    cancel,
    reschedule,
    ics,
    // for the staff side (interviews.service.js)
    core: {
      lock: lockInvitation,
      listSlots,
      cancelCore,
      rescheduleCore,
      cancelComplete,
      payloadOf,
      scheduler,
    },
  };
}

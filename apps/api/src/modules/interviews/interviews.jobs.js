import { emit } from '../../lib/outbox.js';
import { clock } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';
import { issueToken } from '../../lib/tokens.js';
import { reminders } from '../reminders/reminders.service.js';
import { createSchedulerService } from '../scheduler/scheduler.service.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Hourly jobs around interviews (H-13). Every job is safe to run twice: each row is claimed or checked before it acts. */
export function createInterviewJobs(deps) {
  const { prisma } = deps;
  const scheduler = createSchedulerService(deps);

  /** Invited, not booked, and a reminder not sent yet: one reminder with a link that works next to the first one. */
  async function bookingReminders() {
    const now = clock.now();
    const after = await getSetting(prisma, 'hiring.interview_booking_reminder_minutes');
    const due = await prisma.interviewInvitation.findMany({
      where: {
        status: 'OPEN',
        reminderSentAt: null,
        invitedAt: { lte: new Date(now.getTime() - after * MIN) },
        expiresAt: { gt: now },
        application: { status: { in: ['INTERVIEW_INVITED', 'FINAL_INVITED'] } },
      },
      include: { application: { include: { candidate: true, circular: true } } },
      take: 200,
    });
    let sent = 0;
    for (const inv of due) {
      const done = await prisma.$transaction(async (tx) => {
        // The claim makes a parallel run or a retry do nothing.
        const claim = await tx.interviewInvitation.updateMany({
          where: { id: inv.id, status: 'OPEN', reminderSentAt: null },
          data: { reminderSentAt: now },
        });
        if (claim.count === 0) return false;
        // The first link only exists as a hash, so the reminder carries a second one; both stop working with the invitation.
        const token = await issueToken(tx, {
          purpose: 'INTERVIEW_BOOKING',
          subjectType: 'INVITATION',
          subjectId: inv.id,
          ttlMs: Math.max(inv.expiresAt.getTime() - now.getTime(), HOUR),
          maxUses: 0,
          revokeOld: false,
        });
        const { candidate, circular } = inv.application;
        await emit(
          tx,
          'interview.booking_reminder',
          { entityType: 'Application', entityId: inv.applicationId },
          {
            candidate: {
              id: candidate.id,
              name: candidate.fullName,
              email: candidate.email,
              phone: candidate.phone,
              whatsappConsent: candidate.whatsappConsent,
            },
            circularTitle: circular.title,
            token,
            expiresAt: inv.expiresAt.toISOString(),
            discriminator: inv.id,
          },
        );
        return true;
      });
      if (done) sent += 1;
    }
    return { sent };
  }

  /** Interviews starting 23 to 24 hours from now: tell the candidate and the panel once. */
  async function upcoming() {
    const now = clock.now();
    const rows = await prisma.interview.findMany({
      where: {
        status: 'BOOKED',
        startsAt: {
          gte: new Date(now.getTime() + 23 * HOUR),
          lt: new Date(now.getTime() + 24 * HOUR),
        },
      },
      include: {
        panel: { where: { excusedAt: null } },
        officeLocation: true,
        application: { include: { candidate: true, circular: true } },
      },
      take: 200,
    });
    let sent = 0;
    for (const i of rows) {
      const already = await prisma.outboxEvent.count({
        where: {
          eventKey: 'interview.upcoming',
          entityId: i.applicationId,
          payload: { path: ['discriminator'], equals: i.id },
        },
      });
      if (already) continue;
      const { candidate, circular } = i.application;
      await prisma.$transaction((tx) =>
        emit(
          tx,
          'interview.upcoming',
          { entityType: 'Application', entityId: i.applicationId },
          {
            candidate: {
              id: candidate.id,
              name: candidate.fullName,
              email: candidate.email,
              phone: candidate.phone,
              whatsappConsent: candidate.whatsappConsent,
            },
            circularTitle: circular.title,
            startsAt: i.startsAt.toISOString(),
            endsAt: i.endsAt.toISOString(),
            mode: i.mode,
            meetingUrl: i.meetingUrl,
            locationName: i.officeLocation?.name ?? null,
            locationAddress: i.officeLocation?.address ?? null,
            panelUserIds: i.panel.map((m) => m.userId),
            actionUrl: `/app/interviews/${i.id}`,
            discriminator: i.id,
          },
        ),
      );
      sent += 1;
    }
    return { sent };
  }

  /** A booking link past its date stops working; HR decides to re-invite or reject. */
  async function expireInvitations() {
    const now = clock.now();
    const due = await prisma.interviewInvitation.findMany({
      where: { status: 'OPEN', expiresAt: { lt: now } },
      include: { application: { include: { candidate: true, circular: true } } },
      take: 200,
    });
    let expired = 0;
    for (const inv of due) {
      const done = await prisma.$transaction(async (tx) => {
        const claim = await tx.interviewInvitation.updateMany({
          where: { id: inv.id, status: 'OPEN' },
          data: { status: 'EXPIRED' },
        });
        if (claim.count === 0) return false;
        const hr = await tx.user.findMany({
          where: { status: 'ACTIVE', roles: { some: { role: { key: 'HR' }, departmentId: null } } },
          select: { id: true },
        });
        for (const u of hr)
          await reminders.open(tx, {
            kind: 'invitation.expired',
            entityType: 'Application',
            entityId: inv.applicationId,
            recipientUserId: u.id,
            title: `Booking link expired: ${inv.application.candidate.fullName} (${inv.application.circular.title}). Re-invite or reject?`,
            actionUrl: `/app/applications/${inv.applicationId}`,
          });
        return true;
      });
      if (done) expired += 1;
    }
    return { expired };
  }

  /** Safety net: an interview that ended a while ago and still has no completion gets its action pushed again. */
  async function completeSweep() {
    const now = clock.now();
    const late = await prisma.interview.findMany({
      where: { status: 'BOOKED', endsAt: { lt: new Date(now.getTime() - 15 * MIN) } },
      select: { id: true },
      take: 200,
    });
    let pushed = 0;
    for (const { id } of late) {
      const action = await prisma.scheduledAction.findUnique({
        where: { idempotencyKey: `interview.complete:${id}` },
      });
      if (!action || ['DONE', 'CANCELLED', 'RUNNING', 'FAILED'].includes(action.status)) continue;
      if (action.status === 'ON_HOLD') continue;
      await scheduler.enqueue(action);
      pushed += 1;
    }
    return { pushed };
  }

  return { bookingReminders, upcoming, expireInvitations, completeSweep };
}

export const interviewJobs = (deps) => {
  const jobs = createInterviewJobs(deps);
  return {
    queue: 'reminders',
    processors: {
      'interview.booking_reminders': () => jobs.bookingReminders(),
      'interview.upcoming': () => jobs.upcoming(),
      'interview.expire_invitations': () => jobs.expireInvitations(),
      'interview.complete_sweep': () => jobs.completeSweep(),
    },
  };
};

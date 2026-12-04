import { clock, pickRunAt } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';
import { audit } from '../audit/audit.service.js';
import { reminders } from '../reminders/reminders.service.js';
import { transition } from '../applications/transitions.js';
import { createSchedulerService } from '../scheduler/scheduler.service.js';

export const REJECTION_EVENT = {
  NOT_SHORTLISTED: 'rejection.not_shortlisted',
  AFTER_INTERVIEW: 'rejection.after_interview',
  CEO_DECLINED_INTERVIEW: 'rejection.ceo_declined_interview',
  AFTER_CEO: 'rejection.after_ceo',
};

/** One service for every rejection stage (D1 P4 §6): reject now, tell the candidate later. */
export function createRejectionsService(deps) {
  const { prisma, queues } = deps;
  const scheduler = createSchedulerService(deps);

  /** The stage's event and its CANDIDATE × EMAIL rule must both be on, otherwise nobody is emailed. */
  async function emailEnabled(tx, eventKey) {
    const ev = await tx.notificationEvent.findUnique({
      where: { key: eventKey },
      include: { rules: true },
    });
    return Boolean(
      ev?.isEnabled &&
      ev.rules.some((r) => r.audience === 'CANDIDATE' && r.channel === 'EMAIL' && r.isEnabled),
    );
  }

  /**
   * In the caller's transaction. Returns { action } (null when the email is switched off); after the commit the caller
   * passes the action to enqueue(), so the delayed job exists only once the data does.
   */
  async function reject(tx, ctx, applicationId, stage, reason) {
    const now = clock.now();
    await transition(tx, ctx, applicationId, 'REJECTED', {
      reason,
      data: { rejectionStage: stage, rejectionReason: reason ?? null, rejectedAt: now },
    });

    // The candidate must not be able to book or keep a booking once rejected.
    const invitations = await tx.interviewInvitation.findMany({
      where: { applicationId, status: { in: ['OPEN', 'BOOKED'] } },
    });
    if (invitations.length) {
      await tx.interviewInvitation.updateMany({
        where: { id: { in: invitations.map((i) => i.id) } },
        data: { status: 'REVOKED' },
      });
      await tx.actionToken.updateMany({
        where: { id: { in: invitations.map((i) => i.tokenId).filter(Boolean) }, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    const booked = await tx.interview.findMany({ where: { applicationId, status: 'BOOKED' } });
    for (const i of booked) {
      await tx.interview.update({
        where: { id: i.id },
        data: { status: 'CANCELLED', cancelledAt: now, cancelReason: 'Application rejected' },
      });
      await tx.interviewSlot.updateMany({
        where: { id: i.slotId, status: 'BOOKED' },
        data: { status: 'OPEN' },
      });
    }
    await reminders.close(tx, { entityType: 'Application', entityId: applicationId });

    let action = null;
    if (await emailEnabled(tx, REJECTION_EVENT[stage])) {
      const [delay, quiet] = await Promise.all([
        getSetting(prisma, 'hiring.rejection_delay'),
        getSetting(prisma, 'notifications.quiet_hours'),
      ]);
      action = await scheduler.schedule(tx, {
        type: 'rejection.send',
        entityType: 'Application',
        entityId: applicationId,
        runAt: pickRunAt(now, delay.minMinutes, delay.maxMinutes, quiet),
        payload: { applicationId, stage },
        idempotencyKey: `rejection.send:${applicationId}:${stage}`,
        createdById: ctx?.userId,
      });
      await tx.application.update({
        where: { id: applicationId },
        data: { rejectionActionId: action.id },
      });
    }
    await audit(tx, ctx, {
      action: 'application.reject',
      entityType: 'Application',
      entityId: applicationId,
      after: { stage, emailAt: action?.runAt ?? null },
      reason,
    });
    return { action };
  }

  /** After the transaction commits. A failure here is repaired by the scheduler's 5-minute reconcile. */
  async function enqueue(actions) {
    if (!queues) return;
    for (const a of actions.filter(Boolean)) await scheduler.enqueue(a);
  }

  return { reject, enqueue };
}

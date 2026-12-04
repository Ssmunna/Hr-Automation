import { AppError } from '../../lib/errors.js';
import { applyQuietHours, clock, pickRunAt } from '../../lib/time.js';
import { getSetting } from '../../lib/settings.js';
import { audit } from '../audit/audit.service.js';
import { departmentScope } from '../auth/policy.js';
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

  /** `rejection.send:<id>:<stage>`; after a reopen the next rejection of the same stage gets `:r1`, `:r2` … */
  async function actionKey(tx, applicationId, stage) {
    const base = `rejection.send:${applicationId}:${stage}`;
    const earlier = await tx.scheduledAction.count({
      where: { idempotencyKey: { startsWith: base } },
    });
    return earlier ? `${base}:r${earlier}` : base;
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
        idempotencyKey: await actionKey(tx, applicationId, stage),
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

  // ---- HR tools around a rejection (H-17) ---------------------------------------------------------------------

  const mayRead = (ctx) => departmentScope(ctx.access, 'application.view') === 'ALL';

  async function info(ctx, applicationId) {
    if (!mayRead(ctx)) throw new AppError('FORBIDDEN', 'You do not have permission to do this');
    const app = await prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new AppError('NOT_FOUND', 'Application not found');
    return view(app);
  }

  async function view(app) {
    if (!app.rejectionStage) return null;
    const action = app.rejectionActionId
      ? await prisma.scheduledAction.findUnique({ where: { id: app.rejectionActionId } })
      : null;
    const sent = await prisma.notification.findFirst({
      where: {
        entityType: 'Application',
        entityId: app.id,
        eventKey: REJECTION_EVENT[app.rejectionStage],
        status: 'SENT',
      },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true },
    });
    const state = sent
      ? 'SENT'
      : !action
        ? 'OFF'
        : action.status === 'ON_HOLD'
          ? 'ON_HOLD'
          : action.status === 'CANCELLED'
            ? 'CANCELLED'
            : action.status === 'FAILED'
              ? 'FAILED'
              : 'SCHEDULED';
    return {
      stage: app.rejectionStage,
      reason: app.rejectionReason,
      rejectedAt: app.rejectedAt,
      email: {
        state,
        runAt: action?.runAt ?? null,
        sentAt: sent?.sentAt ?? null,
        holdReason: action?.holdReason ?? null,
      },
    };
  }

  /** The rejection email's action, or an INVALID_STATE that says why there is none. */
  async function actionOf(applicationId) {
    const app = await prisma.application.findUnique({ where: { id: applicationId } });
    if (!app) throw new AppError('NOT_FOUND', 'Application not found');
    if (app.status !== 'REJECTED')
      throw new AppError('INVALID_STATE', 'The application is not rejected');
    if (!app.rejectionActionId)
      throw new AppError('INVALID_STATE', 'No rejection email was scheduled');
    return app;
  }

  async function hold(ctx, applicationId, { reason }) {
    const app = await actionOf(applicationId);
    await scheduler.hold(ctx, app.rejectionActionId, reason);
    return view(await prisma.application.findUniqueOrThrow({ where: { id: applicationId } }));
  }

  /** After the run time has passed it goes at the next allowed minute: never in the quiet hours. */
  async function resume(ctx, applicationId) {
    const app = await actionOf(applicationId);
    const quiet = await getSetting(prisma, 'notifications.quiet_hours');
    await scheduler.resume(ctx, app.rejectionActionId, {
      adjustRunAt: (at) => applyQuietHours(at, quiet),
    });
    return view(await prisma.application.findUniqueOrThrow({ where: { id: applicationId } }));
  }

  async function cancelEmail(ctx, applicationId, { reason }) {
    const app = await actionOf(applicationId);
    await scheduler.cancel(ctx, app.rejectionActionId, reason);
    return view(await prisma.application.findUniqueOrThrow({ where: { id: applicationId } }));
  }

  /** Takes a rejected application back to ON_HOLD, as long as the candidate has not been told. */
  async function reopen(ctx, applicationId, { reason }) {
    let actionId = null;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
      const app = await tx.application.findUnique({ where: { id: applicationId } });
      if (!app) throw new AppError('NOT_FOUND', 'Application not found');
      if (app.status !== 'REJECTED')
        throw new AppError('INVALID_STATE', 'The application is not rejected');
      actionId = app.rejectionActionId;
      if (actionId) {
        // A send in progress holds this row, so the check below sees its outcome.
        await tx.$executeRaw`SELECT id FROM scheduled_actions WHERE id = ${actionId}::uuid FOR UPDATE`;
        const action = await tx.scheduledAction.findUniqueOrThrow({ where: { id: actionId } });
        if (action.status === 'DONE')
          throw new AppError('INVALID_STATE', 'The candidate has already been told');
        await tx.scheduledAction.updateMany({
          where: { id: actionId, status: { in: ['PENDING', 'ENQUEUED', 'ON_HOLD', 'RUNNING'] } },
          data: { status: 'CANCELLED', cancelledAt: clock.now(), cancelReason: 'Reopened' },
        });
      }
      const sent = await tx.notification.count({
        where: {
          entityType: 'Application',
          entityId: applicationId,
          eventKey: REJECTION_EVENT[app.rejectionStage],
          status: 'SENT',
        },
      });
      if (sent) throw new AppError('INVALID_STATE', 'The candidate has already been told');
      await transition(tx, ctx, applicationId, 'ON_HOLD', {
        from: ['REJECTED'],
        reason: `Reopened: ${reason}`,
        data: {
          holdReason: `Reopened: ${reason}`,
          rejectionStage: null,
          rejectionReason: null,
          rejectionActionId: null,
          rejectedAt: null,
        },
      });
      await tx.ceoDecision.updateMany({
        where: { applicationId, supersededAt: null },
        data: { supersededAt: clock.now() },
      });
      await audit(tx, ctx, {
        action: 'application.reopen',
        entityType: 'Application',
        entityId: applicationId,
        before: { stage: app.rejectionStage },
        reason,
      });
    });
    if (actionId) await queues?.remove('scheduled-actions', actionId);
    return { id: applicationId, status: 'ON_HOLD' };
  }

  /** HR rejects after a no-show or an expired booking link; the other stages come from their own flows. */
  async function rejectManually(ctx, applicationId, { stage, reason }) {
    const actions = [];
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
      const app = await tx.application.findUnique({ where: { id: applicationId } });
      if (!app) throw new AppError('NOT_FOUND', 'Application not found');
      const noShow =
        app.status === 'ON_HOLD' &&
        (await tx.interview.count({ where: { applicationId, status: 'NO_SHOW' } })) > 0;
      const expired =
        app.status === 'INTERVIEW_INVITED' &&
        (await tx.interviewInvitation.count({ where: { applicationId, status: 'EXPIRED' } })) > 0;
      if (!noShow && !expired)
        throw new AppError(
          'INVALID_STATE',
          'Only an application after a no-show or with an expired booking link can be rejected here',
        );
      const { action } = await reject(tx, ctx, applicationId, stage, reason);
      actions.push(action);
    });
    await enqueue(actions);
    return { id: applicationId, status: 'REJECTED' };
  }

  return { reject, enqueue, info, hold, resume, cancelEmail, reopen, rejectManually };
}

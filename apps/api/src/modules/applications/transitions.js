import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { audit } from '../audit/audit.service.js';

/**
 * The only place an application's status changes. Any edge not listed is INVALID_STATE
 * (docs: D1 phase 2, 04-workflows §2). Callers add their own side effects in the same transaction.
 */
export const EDGES = {
  APPLIED: ['ON_HOLD', 'SHORTLIST_PENDING', 'REJECTED', 'WITHDRAWN'],
  ON_HOLD: ['APPLIED', 'INTERVIEW_INVITED', 'FINAL_INVITED', 'REJECTED', 'WITHDRAWN'],
  SHORTLIST_PENDING: ['APPLIED', 'ON_HOLD', 'INTERVIEW_INVITED'],
  INTERVIEW_INVITED: ['INTERVIEW_BOOKED', 'WITHDRAWN', 'REJECTED'],
  INTERVIEW_BOOKED: ['INTERVIEW_INVITED', 'INTERVIEWED', 'ON_HOLD', 'WITHDRAWN'],
  INTERVIEWED: ['FINAL_INVITED', 'CEO_CHOICE_PENDING', 'ON_HOLD', 'REJECTED'],
  CEO_CHOICE_PENDING: ['FINAL_INVITED', 'REJECTED'],
  FINAL_INVITED: ['FINAL_BOOKED', 'WITHDRAWN'],
  FINAL_BOOKED: ['FINAL_INVITED', 'CEO_DECISION_PENDING', 'ON_HOLD', 'WITHDRAWN'],
  CEO_DECISION_PENDING: ['SELECTED', 'ON_HOLD', 'REJECTED'],
  REJECTED: ['ON_HOLD'], // reopen only; guarded where it is called
  SELECTED: [],
  WITHDRAWN: [],
};

/**
 * @param ctx   { userId?, onBehalfOfUserId?, actorType? ('USER' | 'SYSTEM' | 'CANDIDATE'), requestId?, ip? }
 * @param opts  from: statuses the caller expects; reason; meta (history JSON); data (extra columns written with the status,
 *              e.g. holdReason, rejectionStage)
 */
export async function transition(tx, ctx, applicationId, to, { from, reason, meta, data } = {}) {
  const app = await tx.application.findUnique({ where: { id: applicationId } });
  if (!app) throw new AppError('NOT_FOUND', 'Application not found');
  if (from && !from.includes(app.status))
    throw new AppError('INVALID_STATE', `The application is ${app.status}`);
  if (!EDGES[app.status].includes(to))
    throw new AppError('INVALID_STATE', `${app.status} → ${to} is not allowed`);
  const res = await tx.application.updateMany({
    where: { id: app.id, status: app.status, version: app.version },
    data: { ...data, status: to, statusChangedAt: clock.now(), version: { increment: 1 } },
  });
  if (res.count === 0)
    throw new AppError('CONFLICT', 'The application changed. Reload and try again.');
  await tx.applicationStatusHistory.create({
    data: {
      applicationId: app.id,
      fromStatus: app.status,
      toStatus: to,
      actorType: ctx?.actorType ?? (ctx?.userId ? 'USER' : 'SYSTEM'),
      actorUserId: ctx?.userId ?? null,
      onBehalfOfUserId: ctx?.onBehalfOfUserId ?? null,
      reason: reason ?? null,
      meta: meta ?? undefined,
    },
  });
  await audit(tx, ctx, {
    action: 'application.status',
    entityType: 'Application',
    entityId: app.id,
    before: { status: app.status },
    after: { status: to },
    reason,
  });
  return { ...app, status: to };
}

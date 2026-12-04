import { AppError, PermanentError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { audit } from '../audit/audit.service.js';
import { can } from '../auth/policy.js';
import { getActionType } from './types.js';

const QUEUE = 'scheduled-actions';
const STUCK_RUNNING_MS = 15 * 60 * 1000;
const OVERDUE_MS = 2 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export function createSchedulerService({ prisma, queues, logger }) {
  const find = async (id) => {
    const action = await prisma.scheduledAction.findUnique({ where: { id } });
    if (!action) throw new AppError('NOT_FOUND', 'Scheduled action not found');
    return action;
  };

  /** Puts the delayed BullMQ job in place (jobId = action id, so repeats collapse). */
  async function enqueue(action) {
    const delay = Math.max(0, action.runAt.getTime() - clock.now().getTime());
    await queues.add(QUEUE, 'execute', { id: action.id }, { jobId: action.id, delay });
    await prisma.scheduledAction.updateMany({
      where: { id: action.id, status: { in: ['PENDING', 'ENQUEUED'] } },
      data: { status: 'ENQUEUED', enqueuedAt: clock.now() },
    });
  }

  async function transition(ctx, id, { from, to, data, action, reason, permissionCheck = true }) {
    const before = await find(id);
    assertAllowed(ctx, before, permissionCheck);
    if (!from.includes(before.status))
      throw new AppError('INVALID_STATE', `Cannot ${action} an action that is ${before.status}`);
    const { count } = await prisma.scheduledAction.updateMany({
      where: { id, status: before.status },
      data: { status: to, ...data },
    });
    if (count !== 1) throw new AppError('CONFLICT', 'The action changed; try again');
    await audit(prisma, ctx, {
      action: `scheduled_action.${action}`,
      entityType: 'ScheduledAction',
      entityId: id,
      before: { status: before.status },
      after: { status: to },
      reason,
    });
    return { before, after: await find(id) };
  }

  function assertAllowed(ctx, action, check) {
    if (!check) return;
    const config = getActionType(action.type);
    if (!config?.permission || !can(ctx.access, config.permission))
      throw new AppError('FORBIDDEN', 'You do not have permission to change this action');
  }

  return {
    enqueue,

    /** In the caller's transaction. Repeating the same idempotencyKey returns the existing row. After commit, call enqueue(action). */
    async schedule(
      tx,
      { type, entityType, entityId, runAt, payload = {}, idempotencyKey, createdById },
    ) {
      const existing = await tx.scheduledAction.findUnique({ where: { idempotencyKey } });
      if (existing) return existing;
      return tx.scheduledAction.create({
        data: {
          type,
          entityType,
          entityId: String(entityId),
          runAt,
          payload,
          idempotencyKey,
          createdById,
        },
      });
    },

    async list({ type, status, entityType, entityId, from, to, page = 1, pageSize = 25 }) {
      const where = {
        ...(type ? { type } : {}),
        ...(status ? { status } : {}),
        ...(entityType ? { entityType } : {}),
        ...(entityId ? { entityId } : {}),
        ...(from || to
          ? { runAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
          : {}),
      };
      const [rows, total] = await Promise.all([
        prisma.scheduledAction.findMany({
          where,
          orderBy: { runAt: 'asc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.scheduledAction.count({ where }),
      ]);
      return { data: rows, meta: { page, pageSize, total } };
    },

    /**
     * Holds or cancels every action matching a filter (e.g. all pending rejection emails). Each one goes through the
     * normal checks, so an action the caller may not touch is skipped and counted, not failed.
     */
    async bulk(ctx, { op, filter, reason }) {
      const from = op === 'hold' ? ['PENDING', 'ENQUEUED'] : ['PENDING', 'ENQUEUED', 'ON_HOLD'];
      const rows = await prisma.scheduledAction.findMany({
        where: {
          status: { in: filter.status ? [filter.status].filter((x) => from.includes(x)) : from },
          ...(filter.type ? { type: filter.type } : {}),
          ...(filter.from || filter.to
            ? {
                runAt: {
                  ...(filter.from ? { gte: filter.from } : {}),
                  ...(filter.to ? { lte: filter.to } : {}),
                },
              }
            : {}),
        },
        select: { id: true },
        take: 500,
      });
      let affected = 0;
      let skipped = 0;
      for (const { id } of rows) {
        try {
          if (op === 'hold') await this.hold(ctx, id, reason);
          else await this.cancel(ctx, id, reason);
          affected += 1;
        } catch {
          skipped += 1;
        }
      }
      return { affected, skipped };
    },

    async hold(ctx, id, reason) {
      const { after } = await transition(ctx, id, {
        from: ['PENDING', 'ENQUEUED'],
        to: 'ON_HOLD',
        action: 'hold',
        reason,
        data: { heldById: ctx.userId, holdReason: reason },
      });
      await queues.remove(QUEUE, id);
      return after;
    },

    /** A run time already in the past becomes "now": nothing is skipped, nothing fires in a burst of old times. */
    async resume(ctx, id, { adjustRunAt } = {}) {
      const before = await find(id);
      const base = before.runAt > clock.now() ? before.runAt : clock.now();
      const runAt = adjustRunAt ? await adjustRunAt(base) : base;
      const { after } = await transition(ctx, id, {
        from: ['ON_HOLD'],
        to: 'PENDING',
        action: 'resume',
        data: { runAt, heldById: null, holdReason: null },
      });
      await enqueue(after);
      return find(id);
    },

    async cancel(ctx, id, reason, { permissionCheck = true } = {}) {
      const { after } = await transition(ctx, id, {
        from: ['PENDING', 'ENQUEUED', 'ON_HOLD'],
        to: 'CANCELLED',
        action: 'cancel',
        reason,
        permissionCheck,
        data: { cancelledAt: clock.now(), cancelReason: reason },
      });
      await queues?.remove(QUEUE, id);
      return after;
    },

    async runNow(ctx, id) {
      // A type may refuse "run now" (a rejection email must not go out at night).
      await getActionType((await find(id)).type)?.beforeRunNow?.(await find(id), { prisma });
      const { after } = await transition(ctx, id, {
        from: ['PENDING', 'ENQUEUED'],
        to: 'PENDING',
        action: 'run_now',
        data: { runAt: clock.now() },
      });
      await queues.remove(QUEUE, id);
      await enqueue(after);
      return find(id);
    },

    /** System-side cancel for business code (e.g. the offer was withdrawn). No user permission check. */
    async cancelFor(ctx, id, reason) {
      const action = await prisma.scheduledAction.findUnique({ where: { id } });
      if (!action || !['PENDING', 'ENQUEUED', 'ON_HOLD'].includes(action.status)) return null;
      return this.cancel(ctx, id, reason, { permissionCheck: false }).catch(() => null);
    },

    /**
     * Processor for scheduled-actions:execute. Atomically claims ENQUEUED → RUNNING, so a held, cancelled,
     * finished or early action does nothing. The handler re-checks business state.
     */
    async execute(id, { attemptsMade = 0, attempts = MAX_ATTEMPTS, jobId } = {}, deps) {
      const claimed = await prisma.scheduledAction.updateMany({
        where: { id, status: 'ENQUEUED', runAt: { lte: new Date(clock.now().getTime() + 1000) } },
        data: { status: 'RUNNING', attemptCount: { increment: 1 } },
      });
      if (claimed.count === 0) return 'skipped';
      const action = await find(id);
      try {
        const config = getActionType(action.type);
        if (!config) throw new PermanentError(`No handler for action type ${action.type}`);
        await config.handler(action, deps);
        await prisma.$transaction(async (tx) => {
          await tx.scheduledAction.update({
            where: { id },
            data: { status: 'DONE', executedAt: clock.now(), lastError: null },
          });
          await audit(
            tx,
            { requestId: jobId },
            {
              action: 'scheduled_action.done',
              entityType: 'ScheduledAction',
              entityId: id,
              after: { type: action.type },
            },
          );
        });
        return 'done';
      } catch (err) {
        const permanent = err instanceof PermanentError || attemptsMade + 1 >= attempts;
        await prisma.scheduledAction.update({
          where: { id },
          data: {
            status: permanent ? 'FAILED' : 'ENQUEUED',
            lastError: String(err.message).slice(0, 2000),
          },
        });
        if (permanent) {
          logger?.error({ actionId: id, type: action.type, err }, 'scheduled action failed');
          await prisma.$transaction((tx) =>
            emit(
              tx,
              'scheduled_action.failed',
              { entityType: 'ScheduledAction', entityId: id },
              { type: action.type, error: String(err.message).slice(0, 500) },
            ),
          );
          return 'failed';
        }
        throw err; // BullMQ retries with backoff
      }
    },

    /** Safety net for anything Redis lost (every 5 minutes). */
    async reconcile() {
      const now = clock.now();
      const stuck = await prisma.scheduledAction.updateMany({
        where: { status: 'RUNNING', updatedAt: { lt: new Date(now.getTime() - STUCK_RUNNING_MS) } },
        data: { status: 'ENQUEUED' },
      });
      const candidates = await prisma.scheduledAction.findMany({
        where: {
          OR: [
            { status: 'PENDING' },
            { status: 'ENQUEUED', runAt: { lte: new Date(now.getTime() - OVERDUE_MS) } },
          ],
        },
        orderBy: { runAt: 'asc' },
        take: 100,
      });
      let reenqueued = 0;
      for (const action of candidates) {
        if (action.status === 'ENQUEUED' && (await queues.exists(QUEUE, action.id))) continue;
        await enqueue(action);
        reenqueued += 1;
      }
      return { recoveredRunning: stuck.count, reenqueued };
    },
  };
}

import { AppError } from '../../lib/errors.js';
import { clock } from '../../lib/time.js';
import { emit } from '../../lib/outbox.js';
import { audit } from '../audit/audit.service.js';
import { can } from '../auth/policy.js';

const view = (d) => ({
  id: d.id,
  delegatorId: d.delegatorId,
  delegateId: d.delegateId,
  permissionKeys: d.permissionKeys,
  startsAt: d.startsAt,
  endsAt: d.endsAt,
  reason: d.reason,
  revokedAt: d.revokedAt,
});

export function createDelegationsService({ prisma, access }) {
  return {
    /** Delegations I gave, and delegations I received. */
    async listMine(ctx) {
      const rows = await prisma.approvalDelegation.findMany({
        where: { OR: [{ delegatorId: ctx.userId }, { delegateId: ctx.userId }] },
        orderBy: { startsAt: 'desc' },
      });
      return rows.map(view);
    },

    async create(ctx, input) {
      // Only keys the delegator holds themselves (own roles, not another delegation) can be handed on.
      const own = { global: ctx.access.global, byDept: {}, delegations: [] };
      const missing = input.permissionKeys.filter((k) => !can(own, k));
      if (missing.length)
        throw new AppError(
          'FORBIDDEN',
          `You cannot delegate permissions you do not hold: ${missing.join(', ')}`,
        );
      if (input.delegateId === ctx.userId)
        throw new AppError('VALIDATION_FAILED', 'You cannot delegate to yourself');
      if (input.endsAt <= clock.now())
        throw new AppError('VALIDATION_FAILED', 'The end date is in the past');

      const row = await prisma.$transaction(async (tx) => {
        const delegate = await tx.user.findFirst({
          where: { id: input.delegateId, status: 'ACTIVE' },
        });
        if (!delegate) throw new AppError('NOT_FOUND', 'Delegate not found or not active');
        const d = await tx.approvalDelegation.create({
          data: { ...input, delegatorId: ctx.userId },
        });
        await audit(tx, ctx, {
          action: 'delegation.create',
          entityType: 'ApprovalDelegation',
          entityId: d.id,
          after: view(d),
          reason: input.reason,
        });
        await emit(
          tx,
          'delegation.created',
          { entityType: 'ApprovalDelegation', entityId: d.id },
          { delegateId: d.delegateId },
        );
        return d;
      });
      await access.invalidateUser(input.delegateId);
      return view(row);
    },

    async revoke(ctx, id) {
      const row = await prisma.$transaction(async (tx) => {
        const d = await tx.approvalDelegation.findFirst({ where: { id, delegatorId: ctx.userId } });
        if (!d) throw new AppError('NOT_FOUND', 'Delegation not found');
        if (d.revokedAt) throw new AppError('INVALID_STATE', 'Already revoked');
        const after = await tx.approvalDelegation.update({
          where: { id },
          data: { revokedAt: clock.now() },
        });
        await audit(tx, ctx, {
          action: 'delegation.revoke',
          entityType: 'ApprovalDelegation',
          entityId: id,
          before: view(d),
          after: view(after),
        });
        return after;
      });
      await access.invalidateUser(row.delegateId);
      return view(row);
    },
  };
}

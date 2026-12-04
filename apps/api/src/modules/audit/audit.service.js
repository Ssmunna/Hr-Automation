/** Appends an audit row inside the caller's transaction. */
export function audit(tx, ctx, { action, entityType, entityId, before, after, reason }) {
  return tx.auditLog.create({
    data: {
      actorType: ctx?.userId ? 'USER' : 'SYSTEM',
      actorUserId: ctx?.userId ?? null,
      onBehalfOfUserId: ctx?.onBehalfOfUserId ?? null,
      action,
      entityType,
      entityId: String(entityId),
      before: before ?? undefined,
      after: after ?? undefined,
      reason,
      requestId: ctx?.requestId,
      ip: ctx?.ip,
    },
  });
}

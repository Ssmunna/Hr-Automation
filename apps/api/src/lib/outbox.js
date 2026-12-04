/** Records an event in the caller's transaction. The relay (F-07) turns it into notifications. */
export function emit(tx, eventKey, { entityType, entityId }, payload = {}) {
  return tx.outboxEvent.create({
    data: { eventKey, entityType, entityId: String(entityId), payload },
  });
}

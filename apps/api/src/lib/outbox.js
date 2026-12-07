import { clock } from './time.js';

/**
 * Records an event in the caller's transaction. The relay (F-07) turns it into notifications.
 * The event time comes from the application clock, the same one every delay and schedule is counted from. In
 * production that is the real time; with a fake clock (the end-to-end suite) the stored time stays in step with it.
 */
export function emit(tx, eventKey, { entityType, entityId }, payload = {}) {
  return tx.outboxEvent.create({
    data: { eventKey, entityType, entityId: String(entityId), payload, createdAt: clock.now() },
  });
}

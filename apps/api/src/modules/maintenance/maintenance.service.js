import { clock } from '../../lib/time.js';
import { createOutboxService } from '../outbox/outbox.service.js';

const DAY = 24 * 3600 * 1000;

export function createMaintenanceService(deps) {
  const { prisma } = deps;
  const ago = (days) => new Date(clock.now().getTime() - days * DAY);
  return {
    tokensCleanup: () =>
      prisma.actionToken.deleteMany({ where: { expiresAt: { lt: ago(7) } } }).then((r) => r.count),
    sessionsCleanup: () =>
      prisma.session
        .deleteMany({
          where: { OR: [{ expiresAt: { lt: ago(30) } }, { revokedAt: { lt: ago(30) } }] },
        })
        .then((r) => r.count),
    idempotencyCleanup: () =>
      prisma.idempotencyRecord
        .deleteMany({ where: { createdAt: { lt: ago(1) } } })
        .then((r) => r.count),
    outboxPrune: () => createOutboxService(deps).prune(clock.now()),
  };
}

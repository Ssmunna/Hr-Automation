import { createMaintenanceService } from './maintenance.service.js';

export const maintenanceJobs = (deps) => {
  const m = createMaintenanceService(deps);
  return {
    queue: 'maintenance',
    processors: {
      'tokens.cleanup': () => m.tokensCleanup(),
      'sessions.cleanup': () => m.sessionsCleanup(),
      'idempotency.cleanup': () => m.idempotencyCleanup(),
      'outbox.prune': () => m.outboxPrune(),
    },
  };
};

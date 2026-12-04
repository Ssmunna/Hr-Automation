import { createOutboxService } from './outbox.service.js';

export const outboxJobs = (deps) => {
  const service = createOutboxService(deps);
  return { queue: 'outbox', processors: { relay: () => service.relay() } };
};

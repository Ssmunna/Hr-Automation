import { createNotificationsService } from './notifications.service.js';

export const notificationsJobs = (deps) => {
  const service = createNotificationsService(deps);
  return {
    queue: 'notifications',
    processors: {
      dispatch: (job) => service.dispatch(job.data.outboxId),
      send: (job) =>
        service.send(job.data.id, { attemptsMade: job.attemptsMade, attempts: job.opts.attempts }),
      reconcile: () => service.reconcile(),
    },
  };
};

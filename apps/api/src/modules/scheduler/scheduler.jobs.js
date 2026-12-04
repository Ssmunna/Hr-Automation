import { createSchedulerService } from './scheduler.service.js';

export const schedulerJobs = (deps) => {
  const service = createSchedulerService(deps);
  return {
    queue: 'scheduled-actions',
    processors: {
      execute: (job) =>
        service.execute(
          job.data.id,
          { attemptsMade: job.attemptsMade, attempts: job.opts.attempts, jobId: job.id },
          deps,
        ),
      reconcile: () => service.reconcile(),
    },
  };
};

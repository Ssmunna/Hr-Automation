import { notificationsJobs } from '../modules/notifications/notifications.jobs.js';
import { applicationsJobs, retentionJobs } from '../modules/applications/applications.jobs.js';
import { circularsJobs } from '../modules/circulars/circulars.jobs.js';
import { outboxJobs } from '../modules/outbox/outbox.jobs.js';
import { schedulerJobs } from '../modules/scheduler/scheduler.jobs.js';
import { remindersJobs } from '../modules/reminders/reminders.jobs.js';
import { interviewJobs } from '../modules/interviews/interviews.jobs.js';
import { maintenanceJobs } from '../modules/maintenance/maintenance.jobs.js';

/** Every module's processors, keyed by queue then job name. Later modules add their factory here. */
const FACTORIES = [
  applicationsJobs,
  retentionJobs,
  circularsJobs,
  outboxJobs,
  notificationsJobs,
  schedulerJobs,
  remindersJobs,
  interviewJobs,
  maintenanceJobs,
];

export function collectProcessors(deps) {
  const byQueue = new Map();
  for (const factory of FACTORIES) {
    const { queue, processors } = factory(deps);
    byQueue.set(queue, { ...(byQueue.get(queue) ?? {}), ...processors });
  }
  return byQueue;
}

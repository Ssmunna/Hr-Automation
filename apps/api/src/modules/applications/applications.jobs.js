import { createAccessService } from '../auth/access.js';
import { createRetention } from './applications.retention.js';
import { createApplicationsStaffService } from './applications.staff.service.js';

export const applicationsJobs = (deps) => {
  const service = createApplicationsStaffService(deps);
  const access = createAccessService(deps);
  return {
    queue: 'documents',
    processors: {
      'export.csv': async (job) => service.runExport(job.data, await access.load(job.data.userId)),
    },
  };
};

/** The daily retention job lives on the maintenance queue with the other housekeeping. */
export const retentionJobs = (deps) => {
  const retention = createRetention(deps);
  return {
    queue: 'maintenance',
    processors: { 'candidates.anonymize': () => retention.anonymize() },
  };
};

import { createAccessService } from '../auth/access.js';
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

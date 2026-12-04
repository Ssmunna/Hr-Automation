import { createApplicationsStaffService } from '../applications/applications.staff.service.js';
import { createCircularsService } from '../circulars/circulars.service.js';

/** The global search box (Ctrl K): asks each module for what this person may see; it never queries their tables itself. */
export function createSearchService(deps) {
  const applications = createApplicationsStaffService(deps);
  const circulars = createCircularsService(deps);
  return {
    async search(ctx, q) {
      const [candidates, found] = await Promise.all([
        applications.searchCandidates(ctx, q),
        circulars.search(ctx, q),
      ]);
      return { candidates, circulars: found, employees: [] };
    },
  };
}

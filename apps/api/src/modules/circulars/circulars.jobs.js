import { createCircularsService } from './circulars.service.js';

export const circularsJobs = (deps) => {
  const service = createCircularsService(deps);
  return {
    queue: 'maintenance',
    processors: { 'circulars.close_expired': () => service.closeExpired() },
  };
};

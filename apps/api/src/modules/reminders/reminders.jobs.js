import { createRemindersService } from './reminders.service.js';

export const remindersJobs = (deps) => {
  const service = createRemindersService(deps);
  return { queue: 'reminders', processors: { digest: () => service.digest() } };
};

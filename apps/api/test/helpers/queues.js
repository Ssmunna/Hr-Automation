/** In-memory stand-in for the queue adapter: records jobs by `queue:jobId`. `clear()` simulates a Redis flush. */
export function fakeQueues() {
  const jobs = new Map();
  const raw = new Map(); // the API mounts the queue monitor from this; empty here
  return {
    jobs,
    raw,
    add: async (queue, name, data, opts = {}) => {
      jobs.set(`${queue}:${opts.jobId}`, { queue, name, data, opts });
    },
    remove: async (queue, jobId) => jobs.delete(`${queue}:${jobId}`),
    exists: async (queue, jobId) => jobs.has(`${queue}:${jobId}`),
    clear: () => jobs.clear(),
  };
}

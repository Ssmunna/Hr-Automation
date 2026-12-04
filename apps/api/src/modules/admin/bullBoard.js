import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { requireAuth } from '../../middleware/requireAuth.js';
import { requirePermission } from '../../middleware/requirePermission.js';

/** Queue monitor for job.monitor holders (Admin, HR, CEO). Mounted only where queues exist (the API process). */
export function bullBoardRouter(queues) {
  const adapter = new ExpressAdapter();
  adapter.setBasePath('/api/v1/admin/queues');
  createBullBoard({
    queues: [...queues.raw.values()].map((q) => new BullMQAdapter(q, { readOnlyMode: true })),
    serverAdapter: adapter,
  });
  return [requireAuth, requirePermission('job.monitor'), adapter.getRouter()];
}

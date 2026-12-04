import { z } from 'zod';

const dependency = z.enum(['ok', 'down']);

export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  checks: z.object({ database: dependency, redis: dependency, storage: dependency }).optional(),
  backlog: z
    .object({ oldestPendingOutboxSeconds: z.number(), overdueScheduledActions: z.number() })
    .optional(),
});

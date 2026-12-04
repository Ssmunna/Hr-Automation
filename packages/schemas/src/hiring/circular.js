import { z } from 'zod';

const answers = z.record(z.string(), z.unknown());
const optionalId = z.number().int().positive().nullish();

export const circularCreateSchema = z.object({
  versionId: z.uuid(),
  answers,
  departmentId: z.number().int().positive(),
  officeLocationId: optionalId,
  applicationFormId: optionalId,
});

export const circularUpdateSchema = z.object({
  answers,
  version: z.number().int().positive(),
  departmentId: z.number().int().positive().optional(),
  officeLocationId: optionalId,
  applicationFormId: optionalId,
});

export const circularListQuery = z.object({
  status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'RETURNED', 'PUBLISHED', 'CLOSED']).optional(),
  departmentId: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});

export const circularApproveSchema = z.object({ version: z.number().int().positive().optional() });
export const circularReturnSchema = z.object({ comment: z.string().trim().min(5).max(1000) });
export const circularCloseSchema = z.object({
  reason: z.string().trim().min(3).max(500).optional(),
});
export const circularReopenSchema = z.object({
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(5).max(500),
});
export const shareChannelQuery = z.object({ channel: z.enum(['facebook', 'linkedin', 'bdjobs']) });

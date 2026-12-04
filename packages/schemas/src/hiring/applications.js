import { z } from 'zod';

export const ApplicationStatus = z.enum([
  'APPLIED',
  'ON_HOLD',
  'SHORTLIST_PENDING',
  'INTERVIEW_INVITED',
  'INTERVIEW_BOOKED',
  'INTERVIEWED',
  'CEO_CHOICE_PENDING',
  'FINAL_INVITED',
  'FINAL_BOOKED',
  'CEO_DECISION_PENDING',
  'SELECTED',
  'REJECTED',
  'WITHDRAWN',
]);

/** Reasons that go into the audit log: at least 5 characters, so "ok" is not a reason. */
export const Reason = z.string().trim().min(5, 'At least 5 characters').max(1000);

const statusList = z
  .union([ApplicationStatus, z.array(ApplicationStatus), z.string()])
  .optional()
  .transform((v) =>
    v == null
      ? undefined
      : (Array.isArray(v) ? v : String(v).split(',')).map((s) => s.trim()).filter(Boolean),
  )
  .pipe(z.array(ApplicationStatus).optional());

/** `a.<fieldKey>` (equality) and `a.<fieldKey>.gte|lte` keys are checked against the circular's form in the service. */
export const ListApplicationsQuery = z
  .object({
    circularId: z.uuid().optional(),
    status: statusList,
    q: z.string().trim().min(2).max(100).optional(),
    source: z.enum(['WEB_FORM', 'EMAIL']).optional(),
    sorterId: z.uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .refine((n) => [10, 25, 50].includes(n), 'Use 10, 25 or 50')
      .default(10),
    sort: z
      .enum(['-appliedAt', 'appliedAt', '-expectedSalary', 'expectedSalary', 'name'])
      .default('-appliedAt'),
  })
  .catchall(z.string());

export const HoldBody = z.object({ ids: z.array(z.uuid()).min(1).max(100), reason: Reason });
export const ReasonBody = z.object({ reason: Reason });
export const OptionalReasonBody = z.object({ reason: Reason.optional() });
export const ExportBody = ListApplicationsQuery.omit({ page: true, pageSize: true });

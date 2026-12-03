# D2 · P1 · 06 API: Offer & Onboarding

Conventions: [P1/04 §4](../../D1-2026-12-09-hiring/phase-1-foundation/04-backend-structure.md). Money is sent and returned as decimal strings (`"50000.00"`).

## 1. Salary components (`setting.manage` for writes; read for `offer.create`, `payroll.view`)

| Method · path | Body | Returns |
|---|---|---|
| `GET /salary-components` | `active?` | list ordered by `sort_order` |
| `POST /salary-components` | `{ code, name, kind, role: 'OTHER_EARNING'\|'OTHER_DEDUCTION', sortOrder? }` | component |
| `PATCH /salary-components/:id` | `{ name?, sortOrder?, isActive? }` | component (`INVALID_STATE` on deactivating a system component) |

## 2. Offers

| Method · path | Permission | Body / query | Returns | Errors |
|---|---|---|---|---|
| `GET /offers` | `offer.view` | `status, q, page` | list rows (salary total included) + counts | — |
| `GET /offers/form?applicationId=` | `offer.create` | — | prefill (designation, department), components, offer-form snapshot | `INVALID_STATE` (not SELECTED / live offer exists) |
| `POST /offers` | `offer.create` | `{ applicationId, contractType, workHours, designation, joiningDate, training, overtime, lines: [{ componentId, amount }], extra: { versionId, answers } }` | offer (DRAFT) with totals | `VALIDATION_FAILED`, `CONFLICT` (live offer) |
| `PATCH /offers/:id` | `offer.create` | same fields + `version` | offer | `INVALID_STATE` (SENT or later), `CONFLICT` |
| `POST /offers/:id/submit` | `offer.create` | — + Idempotency-Key | offer (SCHEDULED, `sendsAt`) | `INVALID_STATE` |
| `POST /offers/:id/hold` · `/resume` · `/cancel` | `offer.cancel` | `{ reason }` (hold, cancel) | offer | `INVALID_STATE` |
| `POST /offers/:id/extend` | HR | `{ deadline, reason }` | offer | `INVALID_STATE`, `VALIDATION_FAILED` |
| `POST /offers/record` | `offer.create` · HR | offer body + `{ sentOn, answer: 'NONE'\|'ACCEPTED'\|'DECLINED', declineReason? }` | offer | `CONFLICT` |
| `GET /offers/:id` | `offer.view` | — | detail + timeline + enrollment/letter status | — |

## 3. Public offer and enrollment (token)

| Method · path | Body | Returns | Errors |
|---|---|---|---|
| `GET /public/offer/:token` | — | `{ candidateName, designation, department, contractType, workHours, joiningDate, lines[], total, training?, overtime, deadline, status }` | `TOKEN_INVALID` (expired → page *Offer expired*) |
| `POST /public/offer/:token/accept` | `{ confirm: true }` | `{ enrollUrl }` | `INVALID_STATE` (already answered) |
| `POST /public/offer/:token/decline` | `{ reason? }` | 200 | `INVALID_STATE` |
| `GET /public/enroll/:token` | — | `{ step, versionId, snapshot, prefill, uploadToken }` | `TOKEN_INVALID` |
| `PUT /public/enroll/:token/draft` | `{ answers }` | 200 (autosave each step) | — |
| `POST /public/enroll/:token/submit` | `{ versionId, answers }` | 200 | `VALIDATION_FAILED`, `INVALID_STATE` |

## 4. Enrollments (HR)

| Method · path | Permission | Body | Returns |
|---|---|---|---|
| `GET /enrollments` | `enrollment.view` | `status, page` | list |
| `GET /enrollments/:id` | `enrollment.view` | — | submission (bank masked), photo link |
| `POST /enrollments/:id/bank/reveal` | HR | `{ reason }` | `{ accountNumber }` (audited) |
| `POST /enrollments/:id/return` | `enrollment.view` (HR) | `{ reason }` | enrollment |
| `POST /enrollments/:id/approve` | HR | — + Idempotency-Key | `{ enrollment, employee: { id, code } }` |
| `POST /enrollments/:id/resend-link` | HR | — | enrollment |
| `POST /enrollments/ezhr-export` | `enrollment.export` | `{ onlyNotExported: true } \| { from, to }` | 202 `{ exportId }` |

## 5. Employees

| Method · path | Permission | Body / query | Returns |
|---|---|---|---|
| `GET /employees` | `employee.view` (D for supervisors) | `departmentId, status, contractType, q, page` | list (no salary) |
| `GET /employees/:id` | `employee.view` | — | profile + job (NID masked) |
| `PATCH /employees/:id` | `employee.manage` | personal/job fields + `version` + `reason` | employee |
| `GET /employees/:id/structures` | `payroll.view` | — | structures with lines, changed by |
| `POST /employees/:id/structures` | `employee.manage` + `payroll.view` | `{ effectiveFrom, lines[], overtime, reason }` | structure (`INVALID_STATE` before current/approved period) |
| `GET /employees/:id/bank` | `payroll.view` | — | accounts (masked) |
| `POST /employees/:id/bank` | HR | `{ bankName, isJanata, branchName, routingNumber?, accountName, accountNumber, reason }` | account (old deactivated) |
| `POST /employees/:id/bank/reveal` | HR | `{ reason }` | `{ accountNumber }` |
| `POST /employees/:id/id-card/reprint` | HR | `{ reason }` | request |

## 6. Letters and ID cards

| Method · path | Permission | Body | Returns |
|---|---|---|---|
| `GET /employees/:id/letter` | `letter.send` | — | `{ template: { name, version }, subject, html, sent?, editedByHr }` |
| `PUT /employees/:id/letter` | `letter.send` | `{ subject, html }` (one-off edit; before send) | letter |
| `POST /employees/:id/letter/send` | `letter.send` | — | letter (sent) |
| `POST /employees/:id/letter/resend` | `letter.send` | — | 202 |
| `GET /id-cards` | `idcard.manage` · HR (view) | `status, page` | rows with ID-card fields only |
| `POST /id-cards/export` | `idcard.manage` | `{ ids[] }` | 202 `{ exportId }` |
| `POST /id-cards/done` | `idcard.manage` | `{ ids[] }` | `{ updated[] }` |

## 7. Shared Zod (excerpt)

```js
// packages/schemas/src/onboarding/offers.js
const Money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Amount in taka, e.g. 50000 or 50000.50');

export const OfferBody = z.object({
  applicationId: z.uuid(),
  contractType: z.enum(['PROBATIONARY', 'CONTRACTUAL', 'INTERNSHIP']),
  workHours: z.enum(['FULL_TIME', 'PART_TIME']),
  designation: z.string().trim().min(2).max(120),
  joiningDate: z.iso.date(),
  training: z.object({ required: z.boolean(), from: z.iso.date().optional(), to: z.iso.date().optional() })
    .refine((t) => !t.required || (t.from && t.to && t.to >= t.from), { message: 'Training needs from and to dates', path: ['to'] }),
  overtime: z.object({ eligible: z.boolean(), maxHours: z.number().int().min(1).max(200).optional(), level: z.string().max(20).optional() })
    .refine((o) => !o.eligible || o.maxHours, { message: 'Max hours is required', path: ['maxHours'] }),
  lines: z.array(z.object({ componentId: z.number().int(), amount: Money })).min(1),
  extra: z.object({ versionId: z.uuid(), answers: z.record(z.string(), z.unknown()) }).optional(),
}).refine((o) => o.lines.some((l) => Number(l.amount) > 0), { message: 'Enter at least one amount', path: ['lines'] });
```

Joining date must be ≥ today (server check using Dhaka date), except for `POST /offers/record`.

# D2 · P3 · 06 API: Payroll Engine & Approval

Conventions: [P1/04 §4](../../D1-2026-12-09-hiring/phase-1-foundation/04-backend-structure.md). Money as decimal strings. Every write that changes amounts needs a `reason` (≥ 5 characters) and writes an audit row.

## 1. Salary rules (`salary_rule.manage`; read: `payroll.view`)

| Method · path | Body | Returns | Errors |
|---|---|---|---|
| `GET /salary-rules` | — | rule types with current version, draft flag, placeholder flag | — |
| `GET /salary-rules/:type` | — | schema (field list for the form), versions | — |
| `PUT /salary-rules/:type/draft` | `{ config, effectiveFrom }` | draft version (summary generated) | `VALIDATION_FAILED` (Zod per type; effectiveFrom must be a 1st) |
| `POST /salary-rules/:type/draft/preview` | — | `{ summary, example: { before, after } }` | — |
| `POST /salary-rules/:type/publish` | `{ changeNote }` | published version | `INVALID_STATE` (effective month already has an approved run for that month) |
| `DELETE /salary-rules/:type/draft` | — | 204 | — |

## 2. Runs

| Method · path | Permission | Body / query | Returns | Errors |
|---|---|---|---|---|
| `GET /payroll/runs` | `payroll.view` | `year, type, status` | runs with pipeline step, totals, flags, next owner | — |
| `POST /payroll/runs` | `payroll.prepare` | `{ type: 'MONTHLY', month }` (off-cycle: P5) | run (DRAFT) | `CONFLICT` (live monthly exists) |
| `GET /payroll/runs/:id` | `payroll.view` | — | run + checks panel + `inputsChanged` + allowed actions | — |
| `POST /payroll/runs/:id/compute` | `payroll.prepare` | `{ useCurrentRules?: boolean }` | 202 | `INVALID_STATE` |
| `GET /payroll/runs/:id/items` | `payroll.view` | `q, departmentId, flag, page` | items (summary columns + flag badges) | — |
| `GET /payroll/items/:itemId` | `payroll.view` | — | item + lines (incl. removed) with `calc` + flags | — |
| `POST /payroll/items/:itemId/recompute` | `payroll.prepare` | — | item | `INVALID_STATE` (not HR_REVIEW) |
| `POST /payroll/items/:itemId/lines` | HR: `payroll.line.edit` in HR_REVIEW · CEO: `payroll.ceo_adjust` in CEO_REVIEW | `{ label, kind, amount, reason, periodFrom?, periodTo? }` | line (MANUAL_HR / MANUAL_CEO by actor) + item totals | `INVALID_STATE`, `VALIDATION_FAILED` |
| `POST /payroll/lines/:lineId/edit` | `payroll.line.edit` (HR_REVIEW) | `{ amount, label?, reason }` | new line + old removed | `INVALID_STATE` |
| `POST /payroll/lines/:lineId/remove` | HR in HR_REVIEW; CEO only own MANUAL_CEO lines in CEO_REVIEW | `{ reason }` | line | `INVALID_STATE`, `FORBIDDEN` |
| `POST /payroll/items/:itemId/pay-manually` | `payroll.prepare` | `{ reason }` | item (resolves NO_BANK_ACCOUNT) | `INVALID_STATE` |
| `POST /payroll/runs/:id/submit` | `payroll.prepare` | — + Idempotency-Key | run | `INVALID_STATE` (+ `details.blockingFlags`, `details.failedChecks`) |
| `POST /payroll/runs/:id/pull-back` | `payroll.prepare` | `{ reason }` | run | `INVALID_STATE` |
| `POST /payroll/runs/:id/return` | `payroll.approve` | `{ reason }` | run | `INVALID_STATE` |
| `POST /payroll/runs/:id/approve` | `payroll.approve` (CEO or delegate) | — + Idempotency-Key | run (APPROVED) + `bankSheet: { sendAt?, sendNowRequired }` | `INVALID_STATE` (+ details) |
| `POST /payroll/runs/:id/cancel` | `payroll.prepare` | `{ reason }` | run | `INVALID_STATE` |
| `POST /payroll/runs/:id/register` | `payroll.view` | — | 202 `{ exportId }` | — |
| `GET /payroll/runs/:id/checks` | `payroll.view` | — | reconciliation results | — |

**DB lock errors:** a trigger exception (SQLSTATE `23514` with the message "is approved and locked") maps to `INVALID_STATE` "This payroll is approved and locked" in `lib/errors.js`.

## 3. Shared Zod (excerpt)

```js
// packages/schemas/src/payroll/rules.js
export const RuleSchemas = {
  PER_DAY_RATE: z.object({ components: z.array(z.string()).min(1), divisor: z.union([z.literal(30), z.literal('DAYS_IN_MONTH')]) }),
  ABSENCE_DEDUCTION: z.object({ dayFactor: z.number().min(0).max(5), includeUnpaidLeave: z.boolean() }),
  LATE: z.object({ latesPerDay: z.number().int().min(1).max(31), dayFactor: z.number().min(0).max(5), graceMinutes: z.number().int().min(0).max(120) }),
  ATTENDANCE_ALLOWANCE: z.object({ maxAbsent: z.number().min(0), maxUnpaidLeave: z.number().min(0), maxLate: z.number().int().min(0), prorate: z.boolean() }),
  OVERTIME: z.object({ baseComponent: z.string(), divisor: z.number().positive(), levels: z.record(z.string().regex(/^L\d$/), z.number().positive().max(5)) }),
  DPS: z.object({ prorate: z.boolean() }),
  VARIABLE_KPI: z.object({ capPercent: z.number().min(0).max(1000), prorate: z.boolean() }),
  ROUNDING: z.object({ mode: z.enum(['HALF_UP', 'DOWN', 'UP']), unit: z.union([z.literal(1), z.literal(10)]), per: z.literal('LINE') }),
  PRORATION: z.object({ basis: z.enum(['CALENDAR_DAYS', 'WORKING_DAYS']) }),
  PF: z.object({ employeePercent: z.number().min(0).max(50), employerPercent: z.number().min(0).max(50), baseComponent: z.string() }),
  TAX: z.object({ prorate: z.boolean() }),
  // FESTIVAL_BONUS, FINAL_SETTLEMENT: D2 P5
};
```

Rounding unit 10 is allowed by the schema. The bank sheet then still matches net, because every line is rounded with the same unit.

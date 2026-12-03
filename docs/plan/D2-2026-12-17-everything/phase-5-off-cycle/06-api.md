# D2 · P5 · 06 API: Off-cycle Pay, Tax and PF

Run endpoints after creation (compute, items, lines, submit, approve, register) are those of [P3/06](../phase-3-payroll-engine/06-api.md); bank sheet and pay slips are those of [P4/06](../phase-4-disbursement/06-api.md).

## 1. Create off-cycle runs (`payroll.prepare`)

| Method · path | Body | Returns | Errors |
|---|---|---|---|
| `POST /payroll/runs/festival-bonus/preview` | `{ title, cutoffDate, payDate, percent?, percentReason?, employeeIds? }` (limit to these employees; used for the production smoke test) | `{ eligible[{ employeeId, name, base, amount }], excluded[{ employeeId, name, reason }], total }` | `VALIDATION_FAILED` |
| `POST /payroll/runs/festival-bonus` | same | run (DRAFT → compute queued) | `CONFLICT` (title used this year) |
| `POST /payroll/runs/arrears/calculate` | `{ employeeId, componentCode, from, to, oldAmount, newAmount }` | `{ months[{ month, days, kpi?, amount }], total }` | `VALIDATION_FAILED` |
| `POST /payroll/runs/arrears` | `{ title, payDate, lines: [{ employeeId, label, componentCode?, periodFrom, periodTo, amount, reason }] }` | run | `VALIDATION_FAILED` |
| `POST /payroll/runs/final-settlement` | `{ employeeId, payDate, items: [{ code: 'LEAVE_ENCASHMENT'\|'NOTICE_PAY'\|'NOTICE_SHORTFALL'\|'OTHER_EARNING'\|'RECOVERY', days?, amount?, reason }] }` | run | `CONFLICT` (live settlement), `INVALID_STATE` (no separation recorded) |

## 2. Separation (`employee.manage`)

| Method · path | Body | Returns |
|---|---|---|
| `POST /employees/:id/separation` | `{ separationDate, reason, noticeDays? }` | employee |
| `DELETE /employees/:id/separation` | `{ reason }` | employee (`INVALID_STATE` after the date) |

## 3. Tax and PF (`salary_rule.manage`)

| Method · path | Body / query | Returns |
|---|---|---|
| `GET /tax-pf` | `q, page` | PF rule (current) + employees with current TDS / PF enrolment |
| `PUT /tax-pf/:employeeId` | `{ effectiveFrom, tdsMonthly, pfEnrolled, note? }` | setting (`INVALID_STATE` if that month is approved) |
| `GET /tax-pf/:employeeId/history` | — | settings history |
| PF rule | via `PUT /salary-rules/PF/draft` + publish (P3) | — |

## 4. Shared Zod (excerpt)

```js
// packages/schemas/src/payroll/offcycle.js
export const FestivalBonusRule = z.object({
  percent: z.number().min(0).max(300),
  baseComponent: z.string(),
  minServiceMonths: z.number().int().min(0).max(60),
  belowMin: z.enum(['EXCLUDE', 'PRORATE']),
  deductTds: z.boolean(),
  includeProbation: z.boolean(),
});
export const FinalSettlementRule = z.object({
  perDayComponents: z.array(z.string()).min(1),   // default ['FIXED', 'HOUSE_RENT']
  perDayDivisor: z.number().positive(),           // 30
});
```

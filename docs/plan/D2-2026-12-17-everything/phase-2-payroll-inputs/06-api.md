# D2 · P2 · 06 API: Payroll Inputs

Conventions: [P1/04 §4](../../D1-2026-12-09-hiring/phase-1-foundation/04-backend-structure.md). `month` is always `YYYY-MM` in the API and stored as the 1st.

## 1. Imports (shared)

| Method · path | Permission | Body / query | Returns | Errors |
|---|---|---|---|---|
| `GET /imports/templates/:kind` | by kind | — | `.xlsx` template (staff, kpi) | — |
| `POST /imports` | by kind (staff: `employee.manage`+`payroll.view`; attendance: `attendance.import`; kpi: `kpi.manage`) | `{ kind, month?, fileId }` | `{ importId, headers, suggestedMapping, fields: [{ key, label, required }] }` | `INVALID_STATE` (month locked), `VALIDATION_FAILED` (unreadable) |
| `PUT /imports/:id/mapping` | same | `{ mapping: { [header]: fieldKey }, format? }` | 202 (validation queued) | `VALIDATION_FAILED` (required field unmapped) |
| `GET /imports/:id` | same | `errorsPage` | status, counts, errors (paged), preview rows, warnings (missing employees, corrections to be replaced) | — |
| `GET /imports/:id/error-report` | same | — | `.xlsx` | — |
| `POST /imports/:id/commit` | same | — + Idempotency-Key | `{ committed, skipped[] }` | `INVALID_STATE` (not VALIDATED, month locked) |
| `GET /imports?kind=&month=` | same | — | history | — |

## 2. Attendance

| Method · path | Permission | Body / query | Returns |
|---|---|---|---|
| `GET /attendance?month=` | `attendance.import` · `payroll.view` | `q, page` | rows per employee + `lastImport` + `missing[]` (employed but no row) |
| `PATCH /attendance/:summaryId` | `attendance.import` | `{ presentDays, lateDays, paidLeaveDays, unpaidLeaveDays, absentDays, overtimeHours, reason, version }` | row (`is_corrected`) |
| `POST /attendance` | `attendance.import` | `{ employeeId, month, …values, reason }` (add a missing employee by hand) | row (source MANUAL) |

## 3. KPI

| Method · path | Permission | Body | Returns |
|---|---|---|---|
| `GET /kpi?month=` | `kpi.manage` · `payroll.view` | — | rows (employee, kpi, source) + missing + `lastPull` |
| `POST /kpi/pull` | `kpi.manage` | `{ month }` | 202 → result via `payroll.kpi_missing` / screen poll |
| `PUT /kpi/:employeeId?month=` | `kpi.manage` | `{ kpiPercent, reason }` | entry (MANUAL) |
| `GET /kpi/:employeeId/tracker?month=` | `kpi.manage` | — | `{ kpiPercent? }` live from the tracker (suggestion) |

## 4. Revenue share

| Method · path | Permission | Body | Returns |
|---|---|---|---|
| `GET /revenue-share?month=` | `payroll.revenue_share.set` · `payroll.view` | — | rows + total |
| `PUT /revenue-share?month=` | `payroll.revenue_share.set` | `{ entries: [{ employeeId, amount, note? }] }` (amount `"0"` removes) | rows + total (`INVALID_STATE` if locked) |

## 5. Staff portal invitations

| Method · path | Permission | Body | Returns |
|---|---|---|---|
| `POST /employees/invite-to-portal` | HR | `{ employeeIds[] }` or `{ all: true }` (ACTIVE without a user) | `{ invited[], skipped[{ id, reason }] }` |

## 6. Tracker client (outbound)

```js
// integrations/tracker/client.js
const KpiResponse = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  generatedAt: z.iso.datetime({ offset: true }),
  items: z.array(z.object({
    employeeCode: z.string().regex(/^SS-\d{4,}$/),
    kpiPercent: z.number().min(0).max(1000).multipleOf(0.01),
  })),
});

export async function fetchKpi(month, { baseUrl, apiKey, timeoutMs }) {
  const res = await fetch(`${baseUrl}/api/saf/v1/kpi?month=${month}`, {
    headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status >= 500 || res.status === 429) throw new RetryableError(`tracker ${res.status}`);
  if (!res.ok) throw new PermanentError(`tracker ${res.status}`);
  const body = KpiResponse.parse(await res.json());
  if (body.month !== month) throw new PermanentError('tracker returned a different month');
  return body.items;
}
```

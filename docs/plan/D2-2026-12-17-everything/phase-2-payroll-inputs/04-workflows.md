# D2 · P2 · 04 Workflows: Imports and Monthly Inputs

## 1. Import

```mermaid
stateDiagram-v2
  [*] --> UPLOADED: file stored
  UPLOADED --> VALIDATED: mapping applied, rows parsed + validated (errors stored)
  VALIDATED --> VALIDATED: new mapping / re-validate
  VALIDATED --> COMMITTED: confirm (good rows applied in one transaction)
  UPLOADED --> FAILED: unreadable file
  COMMITTED --> REPLACED: a later attendance/KPI commit for the same month
```

```mermaid
sequenceDiagram
  participant H as HR
  participant A as API
  participant W as Worker
  participant DB as Postgres
  H->>A: POST /imports {kind, month?, fileId}
  A->>DB: data_imports UPLOADED
  A->>A: read header → saved mapping by header hash?
  A-->>H: {importId, headers, suggestedMapping, fields}
  H->>A: PUT /imports/:id/mapping {mapping, format?}
  A->>W: documents:import.validate (jobId = import id)
  W->>DB: parse rows, validate, store errors + counts → VALIDATED; save mapping for this header
  H->>A: GET /imports/:id (poll) → counts, errors page, preview
  H->>A: POST /imports/:id/commit (Idempotency-Key)
  A->>DB: BEGIN; lock month (attendance/KPI) or codes (staff); apply good rows; COMMITTED; audit; COMMIT
```

Validation runs in the worker, so a 2,000-row file never blocks an HTTP request. The commit re-validates the stored rows inside the transaction; anything that became invalid since (for example an employee code taken meanwhile) is skipped and reported.

## 2. Month input lock

| Month's MONTHLY run status | Attendance import / correct | KPI pull / manual / upload | Revenue share |
|---|---|---|---|
| none, DRAFT, COMPUTING | allowed | allowed | allowed |
| HR_REVIEW | allowed → run gets `inputs_changed` banner; HR recomputes | allowed → banner | allowed → banner |
| CEO_REVIEW | blocked (HR must pull the run back to HR review) | blocked | blocked |
| APPROVED and later | blocked (use arrears) | blocked | blocked |

The banner is computed, not stored: if `max(updated_at)` of the month's inputs is later than `payroll_runs.computed_at`, the run shows "Inputs changed since compute. Recompute".

## 3. Monthly start (2nd at 10:00)

```mermaid
sequenceDiagram
  participant J as payroll.monthly_start (2nd 10:00 Dhaka)
  participant DB as Postgres
  participant T as Tracker API
  J->>DB: create MONTHLY run for previous month (DRAFT) unless one exists (ux_payroll_runs_monthly_live)
  J->>T: GET /api/saf/v1/kpi?month=2026-12
  T-->>J: items
  J->>DB: upsert kpi_entries (API), skip MANUAL rows; sync run row
  J->>DB: reminder payroll.attendance → HR ("Upload December attendance")
  J->>DB: outbox payroll.attendance_due (HR); payroll.kpi_missing if any missing
```

- The 2nd is used even when it falls on a weekend; HR can upload whenever they are in. The job's day and time come from settings.
- If the job runs again (manual "Run now"), it is a no-op for the run and re-pulls KPI.

## 4. KPI pull

```mermaid
flowchart TD
  P[Pull from tracker] --> R{HTTP 200 + valid schema?}
  R -- no --> F[sync run FAILED · integration.failed to Admin · payroll.kpi_missing to HR · keep existing entries]
  R -- yes --> L[for each item]
  L --> K{employeeCode known?}
  K -- no --> U[record as unmatched]
  K -- yes --> M{existing MANUAL entry?}
  M -- yes --> S[keep manual, store tracker value as suggestion]
  M -- no --> W[upsert API entry]
  W --> D[done: n found of m employees in the month]
```

The suggestion for a manual row is not a column. The screen calls the tracker again only when HR opens that row. The last pull's raw response is kept on the sync run (`integration_sync_runs.detail`, JSON) for 30 days.

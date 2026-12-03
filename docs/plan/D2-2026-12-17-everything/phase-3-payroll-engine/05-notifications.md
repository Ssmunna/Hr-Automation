# D2 · P3 · 05 Notifications, Reminders, Jobs

## 1. Events

| Event | Audience → channels | Trigger | Variables (besides globals) |
|---|---|---|---|
| `payroll.ready_for_review` | HR → E, A | compute done | `run.title`, `run.employeeCount`, `run.netTotal`, `run.blockingFlags`, `actionUrl` |
| `payroll.compute_failed` | HR → E, A · ADMIN → A | compute error | `run.title`, `error`, `actionUrl` |
| `payroll.approval_requested` | CEO (+ delegates) → E, A, T | submit | `run.title`, `run.employeeCount`, `run.netTotal`, `submittedBy.name`, `actionUrl` |
| `payroll.returned` | HR → E, A | CEO return / HR pull back | `run.title`, `reason`, `by.name`, `actionUrl` |
| `payroll.approved` | HR → E, A | approve | `run.title`, `approvedBy.name`, `onBehalfOf.name?`, `bankSendAt?`, `actionUrl` |
| `rules.published` | HR, ADMIN → A | rule version published | `rule.name`, `version`, `effectiveFrom`, `summary`, `by.name` |

Money in staff notifications is shown as `BDT 3,146,600`. These emails go only to HR and the CEO; no salary figure is sent to anyone else.

## 2. Reminders

| Kind | Opened | Recipients | Closed | Digest title |
|---|---|---|---|---|
| `payroll.review` | compute done / returned | HR users | submit / cancel | "Review payroll: {{run.title}} ({{flags}} flags to check)" |
| `payroll.approve` | submit | CEO + delegates with `payroll.approve` | approve / return / pull back | "Approve payroll: {{run.title}}" |

## 3. Jobs

| Job | Queue | When | Idempotency |
|---|---|---|---|
| `payroll.compute` | payroll (concurrency 1) | on compute / recompute | jobId `compute:<runId>:<seq>`; run row lock; status check |
| `payroll.register` | documents | on export | jobId `register:<runId>:<updatedAt>` |

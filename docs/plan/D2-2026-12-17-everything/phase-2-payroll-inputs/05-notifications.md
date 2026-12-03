# D2 · P2 · 05 Notifications, Reminders, Jobs

## 1. Events

| Event | Audience → channels | Trigger | Variables (besides globals) |
|---|---|---|---|
| `payroll.attendance_due` | HR → E, A | monthly start | `month.label`, `actionUrl` (`/app/payroll/attendance?month=`) |
| `payroll.import_failed` | importing user → A · HR → E | validation job fails | `import.kind`, `file.name`, `error` |
| `payroll.import_ready` | importing user → A | validation done | `import.kind`, `counts.ok`, `counts.errors`, `actionUrl` |
| `payroll.kpi_missing` | HR → E, A | pull finished with missing employees or failed | `month.label`, `missingCount`, `actionUrl` |
| `staff.portal_invited` | EMPLOYEE → E | HR bulk "Invite to portal" | `employee.firstName`, `employee.code`, `setPassword.url` (same template family as `employee.account_created`) |

## 2. Reminders

| Kind | Opened | Recipients | Closed |
|---|---|---|---|
| `payroll.attendance` | monthly start | HR users | attendance import for the month committed |
| `payroll.kpi` | pull finished with missing employees | HR users | no employee in the month lacks KPI |

## 3. Jobs

| Job | Queue | Schedule | Idempotency |
|---|---|---|---|
| `payroll.monthly_start` | payroll | day `payroll.attendance_day` at `payroll.attendance_time` | run unique per month; KPI upserts |
| `kpi.pull` | integrations | from monthly start or the button | jobId `kpi.pull:<month>:<minute>`; upserts |
| `import.validate` | documents | on mapping save | jobId = import id |
| `import.error_report` | documents | on request | jobId `report:<importId>` |

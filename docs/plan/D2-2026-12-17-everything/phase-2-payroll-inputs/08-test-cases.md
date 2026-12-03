# D2 · P2 · 08 Test Cases: Payroll Inputs

## Staff import (P-02)

| ID | Type | Case | Expected |
|---|---|---|---|
| SI-01 | I | Template download | Headers include every active component code |
| SI-02 | I | 42 rows, 4 bad (bad email, unknown department, duplicate code, 9-digit account) | VALIDATED with 38 ok / 4 errors, each with row, column and message; error report `.xlsx` has an Error column |
| SI-03 | I | Commit | 38 employees ACTIVE (IMPORTED), structures from `import.salary_effective_from`, accounts encrypted (no plain number in DB or logs), tax settings; the sequence moves past the highest code |
| SI-04 | I | Same file again | All 38 rows → "already exists" errors; nothing created |
| SI-05 | I | Two rows with the same account number | Second row error (blind index) |
| SI-06 | I | Row with a future joining date | Employee PRE_JOINING |
| SI-07 | I | Excel serial date `45992` and `03/12/2026` | Both parsed to dates correctly |
| SI-08 | I | Invite to portal for all | Users + invites for ACTIVE employees without a user; staff users already linked are skipped |
| SI-09 | E | Wizard 4 steps | Matches the four staff-import PNGs |

## Attendance (P-03)

| ID | Type | Case | Expected |
|---|---|---|---|
| AT-01 | I | Monthly summary file with a new header | Mapping step required; after commit, the mapping is saved; next month's file with the same header is auto-mapped |
| AT-02 | I | Present + leave + absent > days in month | Row error |
| AT-03 | I | Employee code of someone who joined after the month | Row error |
| AT-04 | I | Re-import the same file | Same summaries; previous import REPLACED; counts identical (idempotent) |
| AT-05 | I | Re-import after a manual correction | Confirm warning lists the correction; after commit it is replaced |
| AT-06 | I | Daily log with in-times 09:05, 09:12, 09:30 and grace 10 min, start 09:00 | Late days = 2 |
| AT-07 | I | Correct a row without a reason | 400 |
| AT-08 | I | Correct while the run is in CEO_REVIEW | `INVALID_STATE` |
| AT-09 | I | Import while the run is in HR_REVIEW | Allowed; run reports "inputs changed" |
| AT-10 | I | Monthly start job on 2 Jan 10:00 (fake clock), twice | One DECEMBER run; KPI pulled; `payroll.attendance` reminder for HR; second run is a no-op |

## KPI and revenue share (P-04)

| ID | Type | Case | Expected |
|---|---|---|---|
| KP-01 | I | Tracker returns 40 of 42 employees + 1 unknown code | 40 API entries; 2 missing listed; unknown code recorded; `payroll.kpi_missing` |
| KP-02 | I | Tracker returns another month / invalid JSON / 503 ×3 | Permanent fail / permanent fail / retried then failed; existing entries untouched |
| KP-03 | I | Manual entry without a reason / with one | 400 / MANUAL entry |
| KP-04 | I | Pull again after a manual entry | Manual kept; suggestion endpoint shows the tracker value |
| KP-05 | I | Upload KPI file | IMPORT entries; manual rows untouched |
| KP-06 | I | KPI 120% | Stored 120.00 (cap happens in the engine) |
| KP-07 | I | HR edits revenue share | 403 |
| KP-08 | I | CEO saves revenue share for 3 employees, then sets one to 0 | 2 rows remain; total correct |
| KP-09 | I | Revenue share after the run is APPROVED | `INVALID_STATE` |
| KP-10 | E | KPI screen with 2 missing | Matches *KPI.png* (amber rows, Enter manually) |

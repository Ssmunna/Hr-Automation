# D2 · P5 · 04 Workflows: Off-cycle Runs and Separation

## 1. Same pipeline, different line builders

```mermaid
flowchart LR
  W[Wizard: type + details] --> C[Create run DRAFT with params]
  C --> K[Compute: line builder by type]
  K --> HR[HR review: edit/add/remove with reason, flags]
  HR --> CEO[CEO review: Others +/-; approve]
  CEO --> L[Locked]
  L --> BS[Bank sheet: pay date from params, preview, hold, send]
  BS --> PS[Pay slips 5 h later]
  PS --> DONE[COMPLETED]
```

| Run type | Line builder (`payroll/engine/offcycle/*.js`, pure) | Inputs |
|---|---|---|
| FESTIVAL_BONUS | `festivalBonus(ctx, rule, params)` | structures on the cutoff date, joining/separation dates |
| ARREARS | `arrears(ctx, params.lines)` | HR-entered lines; calculator reads approved run item snapshots (KPI) and structures |
| FINAL_SETTLEMENT | `settlement(ctx, rule, params.items)` | structure on the separation date, HR-entered items |

The state machine, permissions, reminders, lock triggers, reconciliation, bank sheet and pay slips are exactly those of [P3/04](../phase-3-payroll-engine/04-workflows.md) and [P4/04](../phase-4-disbursement/04-workflows.md).

**Recompute for off-cycle runs:** the builder regenerates the system lines from `params` (bonus: the eligibility list and amounts; arrears and settlement: the lines HR entered in the wizard, stored in `params`). HR's later manual edits on the review screen follow the same carry-over rules.

## 2. Separation

```mermaid
stateDiagram-v2
  ACTIVE --> ACTIVE: HR records separation (date, reason, notice)
  ACTIVE --> SEPARATED: employees.separate job on the day after the separation date
  SEPARATED --> SEPARATED: settlement run COMPLETED → "Settled on …"
  SEPARATED --> [*]: login disabled after separation.portal_days
```

| Step | Effect |
|---|---|
| Record separation | audit; reminder `settlement.create` for HR ("Create the final settlement for Shahed Karim"); open ID card / equipment notes are left to HR |
| Monthly run of the separation month | includes the employee up to the separation date (LEFT_MID_MONTH) |
| Settlement run created | `ux_payroll_runs_settlement_live` (partial unique on `(params->>'employeeId')` for live FINAL_SETTLEMENT runs, payroll-extras §5) |
| Settlement COMPLETED | profile "Settled on 15 Feb 2027"; reminder closed |
| Cancel separation (before the date) | HR, reason; separation fields cleared |

Both partial indexes are already in [payroll-extras.sql](../phase-2-payroll-inputs/payroll-extras.sql) §5 (landed with P-01, tested on PostgreSQL 18).

## 3. Tax and PF settings change

Editing TDS or PF for an employee creates a row effective from a month (always a 1st). A change for a month whose monthly run is already approved is refused ("Use arrears"). A change for a month in review shows the run's "Inputs changed" banner, as with attendance.

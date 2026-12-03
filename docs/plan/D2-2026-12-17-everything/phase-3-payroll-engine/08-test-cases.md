# D2 · P3 · 08 Test Cases: Payroll Engine & Approval

## Engine (P-05), unit, table-driven from [07 §3 and §6](07-salary-engine.md)

| ID | Case | Expected net (and key lines) |
|---|---|---|
| EG-A | Example A (Riad) | 81,642 (OT 1,442; variable 8,200) |
| EG-B | Example B (joins 13 Dec) | 24,283; JOINED_MID_MONTH "19 of 31" |
| EG-C | Example C (absence + 4 lates) | 56,766 (two deductions of 1,867) |
| EG-D | Example D (missing KPI) → KPI 90 % + recompute | 39,600 + MISSING_KPI → 45,000, flag resolved |
| EG-E | Example E (KPI 120 %) | 48,500 (variable 6,000) |
| EG-F | Example F (OT 26 h, max 20, L2) | OT 6,000; OVERTIME_CAPPED |
| EG-G | Example G (raise from 16 Jan) | 84,321 (fixed 52,581; variable 9,708); STRUCTURE_CHANGED_MID_MONTH |
| EG-H | Example H (TDS + PF) | 66,000; employer PF 2,500 as INFO, not in net |
| EG-I | Example I late 2 / late 3 | 43,500 / 40,600 |
| EG-J | Example J (unpaid leave 2) | 39,200 |
| EG-K | Example K (negative) | − 1,391; NEGATIVE_NET blocking |
| EG-L | Example L (leaves 10 Dec) | 14,580; LEFT_MID_MONTH |
| EG-R | Rounding 1,866.50 / 1,866.49 / 1,866.6667 | 1,867 / 1,866 / 1,867 |
| EG-E1…E12 | Edge cases in [07 §6](07-salary-engine.md) | as listed |
| EG-DET | Run `computeItem` 100 times on the same context | identical output (deep equal) |
| EG-SNAP | Rule v3 published for February while January is computed | January lines use v2 (snapshot) |

## Compute and review (P-06, P-07)

| ID | Type | Case | Expected |
|---|---|---|---|
| PR-01 | I | Compute December with 42 employees (fixture) | HR_REVIEW; 42 items; totals = Σ items; `rules_snapshot` stored; `payroll.review` reminder |
| PR-02 | I | Compute twice with the same inputs | Identical lines (ids aside) and totals |
| PR-03 | I | PRE_JOINING employee with a structure from 3 Jan | Not in December |
| PR-04 | I | Non-Janata account | `pay_manually = true`; NOT_JANATA info |
| PR-05 | I | No bank account → "Pay manually" with reason | Flag resolved; `pay_manually`; Submit allowed if no other blockers |
| PR-06 | I | HR edits a system line (DPS 2,000 → 0, reason) then recompute | After recompute: regenerated DPS line is removed with the same reason; the manual replacement still points at it; net unchanged |
| PR-07 | I | HR removes a line without a reason | 400 |
| PR-08 | I | Submit with 2 blocking flags | `INVALID_STATE` with `blockingFlags: 2` |
| PR-09 | I | Attendance corrected after compute | Run shows `inputsChanged`; recompute clears it |
| PR-10 | I | Compute job throws mid-way on recompute | Whole transaction rolled back; run back to HR_REVIEW with `compute_error`; previous lines and totals intact |
| PR-11 | I | Two compute requests at once | One computes; the second exits "already computed" |
| PR-12 | E | HR review screen | Matches *HR review.png*: expand row, crossed-out removed line, flags panel, Submit disabled |

## CEO and lock (P-08, P-09)

| ID | Type | Case | Expected |
|---|---|---|---|
| CA-01 | I | CEO adds "Others addition 5,000" without a reason / with one | 400 / MANUAL_CEO line; totals updated |
| CA-02 | I | CEO tries to edit an HR line | 403 |
| CA-03 | I | HR adds a line while the run is in CEO_REVIEW | `INVALID_STATE` |
| CA-04 | I | Approve with the same Idempotency-Key twice | One approval; same response |
| CA-05 | I | Delegate approves during an active delegation | APPROVED; `on_behalf_of_user_id` = CEO; audit "on behalf of CEO"; banner shown in the UI |
| CA-06 | I | Delegate after the delegation ended | 403 |
| CA-07 | I | After approval: edit line / add line / recompute / pay-manually / attendance correction for that month / revenue share | All `INVALID_STATE`; direct SQL update raises the trigger error |
| CA-08 | I | Return to HR | HR_REVIEW; CEO lines kept; `payroll.returned` to HR |
| CA-09 | I | Approve → outbox `payroll.approved` handled | Bank sheet created (P4 fixture) |
| CA-10 | I | Register export (approved run) | `.xlsx` with Register, Changes, Flags sheets; totals row equals run totals; title "Approved by …" |
| CA-11 | I | Reconciliation with a corrupted cached total (forced in test) | Submit/Approve refused with `failedChecks` |
| CA-12 | E | CEO approve dialog and locked view | Match *CEO approve dialog.png* and *CEO locked.png* |

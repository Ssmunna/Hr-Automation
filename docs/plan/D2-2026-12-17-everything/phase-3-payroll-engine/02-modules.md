# D2 · P3 · 02 Modules: Payroll Engine & Approval

Cards P-05 … P-09 ([00-scope](../00-scope.md)). Days: Fri 11 Dec (P-05), Sat 12 Dec. Covers salary rules, computing a run, HR review, CEO review and approval, the lock, the payroll register and reconciliation.

- **Engine, formulas and worked examples:** [07-salary-engine.md](07-salary-engine.md).
- **Design PNGs:** *Salary rules*, *Payroll runs*, *HR review*, *CEO review*, *CEO review (delegate)*, *CEO approve dialog*, *CEO locked*, *My tasks HR* (Review payroll item).

## 1. Modules

| Module | Owns | Purpose |
|---|---|---|
| `salary-rules` | `salary_rule_versions` | Rule list, per-type form, draft → publish with effective month, version history, placeholder banner |
| `payroll` | `payroll_runs`, `payroll_items`, `payroll_lines`, `payroll_flags`, `payroll_run_history` | Runs list, compute job, HR review, CEO review, approve, register export, reconciliation |
| `payroll/engine` | — | Pure calculation ([07](07-salary-engine.md)) |

## 2. Salary rules (P-05)

**Screen** (*Salary rules.png*, at `/app/payroll/rules`, `salary_rule.manage`, HR):
- Left: rule list (Per-day rate, Absence deduction, Late rule, Attendance allowance, Overtime levels, DPS, Variable salary by KPI, Rounding, Proration, Festival bonus, PF, Tax).
- Right: the selected rule's form, then **Version history** (v3 Draft · v2 Current · v1 Replaced) with each version's one-line summary.
- **Save new version** saves the draft. A **Publish** action with an effective month (1st only) and a change note publishes it.
- The amber banner "Placeholder rules. Confirm with HR before 2 Jan." shows while any rule in force is a placeholder. Publishing a version clears `is_placeholder` for that rule.
- The CEO and the Admin cannot edit rules (separation of duties, [D1/P1/02](../../D1-2026-12-09-hiring/phase-1-foundation/02-roles-permissions.md)).

**Forms per rule type.** The design draws only the Late rule. The others use the same layout, a Panel with inline fields, built from each type's Zod schema:

| Rule | Form fields |
|---|---|
| Per-day rate | components included (checkboxes of earning components), divisor (30 / days in month) |
| Absence deduction | day factor, include unpaid leave (yes/no) |
| Late rule | "Every [3] lates count as [1] day of absence", grace minutes, effective from |
| Attendance allowance | max absent days, max unpaid leave days, max lates, prorate for joiners |
| Overtime levels | hourly base component, divisor (208), table of levels (key, label, rate) |
| DPS | prorate for joiners (yes/no) |
| Variable salary by KPI | cap %, prorate |
| Rounding | mode (half up / down / up), unit (1 / 10), per line |
| Proration | basis (calendar days / working days) |
| Festival bonus, PF, Tax | see D2 P5 |

The publish dialog shows **"What changes"**: the summary diff plus one worked example recalculated with the new version (example A from [07 §3](07-salary-engine.md) with old and new values).

## 3. Payroll runs (P-06)

**Runs list** (*Payroll runs.png*, at `/app/payroll/runs`, `payroll.view`):
- Columns: month and type, status, the 7-dot pipeline (Draft → Computing → HR review → Waiting for CEO → Approved → Disbursing → Completed; grey when cancelled), headcount, total net, flags, and whose turn it is ("HR", "CEO", "System").
- **New run** creates off-cycle runs (D2 P5). Monthly runs are created by the job on the 2nd, or by HR via "Create December run" when none exists.

**Compute** (HR, `payroll.prepare`) is allowed in DRAFT or HR_REVIEW. The run → COMPUTING, then job `payroll:compute` (concurrency 1, one attempt):
1. Load the rule versions in force (or the run's snapshot on recompute) and store `rules_snapshot`.
2. Select employees ([07 §4](07-salary-engine.md)).
3. For each employee: build the context from structures, attendance, KPI, revenue share, tax settings and the bank account; `computeItem()`; upsert the item with its input snapshot; regenerate system lines ([04 §3](04-workflows.md)); set flags; set `pay_manually` for non-Janata accounts.
4. Delete items of employees who are no longer eligible (audited).
5. Totals and flag counts on the run; status → HR_REVIEW; `computed_at`.
6. On error, the run returns to its previous status with `compute_error`, and HR sees a red banner with the message.

The whole compute runs in **one transaction** (interactive, 120 s timeout; at 500 employees this is about 5,000 line rows), loading inputs in batches of 50. A failure therefore leaves the previous lines untouched. The run row is locked (`FOR UPDATE`) during compute, so a second compute waits and then exits ("already computed at …").

**Recompute employee** (HR, in HR_REVIEW): the same steps for one item. It is used after fixing an input (KPI, attendance, bank account).

## 4. HR review (P-07)

**Screen** (*HR review.png*, at `/app/payroll/runs/:id` while HR_REVIEW):
- Header: "Review payroll: December 2026 · Monthly · In HR review · 42 employees"; **Export register**; **Submit to CEO** (disabled while blocking flags > 0).
- Stat strip: Employees · Gross · Deductions (red) · Net (teal) · Flags (amber).
- Table per employee: present, late, leave, absent, gross, deductions, net, flag badges.
- Expanding a row shows its **line items**: label, source tag, amount (deductions shown as "− 2,000"), **Edit** and **Remove**, plus **Add line**. Removed lines stay crossed out with "Removed by Safwana Rahman: …". The footer note reads "Every change needs a reason. Removed lines stay on the list, crossed out."
- Flags panel (right): blocking flags in red cards and info flags in amber, each with its action (Enter KPI, Add bank account, Pay manually, Recompute employee).
- Banner when inputs changed since compute: "Attendance changed after this run was computed. **Recompute**".

Line actions (`payroll.line.edit`, reason ≥ 5 characters, audited):

| Action | Effect |
|---|---|
| Edit | the old line is removed (reason); a new MANUAL_HR line with the new amount and `replaces_line_id` is created. The label is kept unless changed |
| Remove | `removed_at`, `removed_by_id`, `removed_reason` |
| Add line | MANUAL_HR line: label, earning/deduction, amount, reason, optional period (arrears-like corrections are still done in an ARREARS run) |

Item and run totals are recalculated in the same transaction.

**Submit to CEO:**
- requires zero blocking flags and a passing reconciliation (§7);
- run → CEO_REVIEW; history; close reminder `payroll.review`;
- open `payroll.approve` for the CEO and delegates with `payroll.approve`; outbox `payroll.approval_requested`.

**Pull back** (HR, in CEO_REVIEW, reason): returns the run to HR_REVIEW; CEO reminders close.

**Cancel run** (HR, DRAFT/HR_REVIEW, reason): CANCELLED. A new monthly run for that month can then be created.

## 5. CEO review and approval (P-08)

**Screen** (*CEO review.png*, the same layout read-only for HR lines):
- Header: "Approve payroll: December 2026"; **Return to HR** (reason); **Approve**.
- Per employee: **Others addition** / **Others deduction** (`payroll.ceo_adjust`). These create MANUAL_CEO lines with a required reason, and the CEO can remove their own lines.
- **Delegate view** (*CEO review (delegate).png*): the amber banner "You are approving on behalf of the CEO (delegation until 12 Dec 2026)". All actions stay available, and decisions record `on_behalf_of_user_id`.
- **Approve dialog** (*CEO approve dialog.png*): totals (employees, gross, deductions, net), bank sheet date ("The bank sheet will be sent on Thu 10 Dec 2026, 10:00 AM after a preview to HR and you on 8 Dec"), the warning "After approval nothing in this run can change", **Approve** (Idempotency-Key).

**Approve** (one transaction):
1. Run must be CEO_REVIEW with zero blocking flags; reconciliation passes.
2. Status APPROVED, `approved_by_id`, `approved_at`, `on_behalf_of_user_id`; history; audit.
3. Close `payroll.approve` reminders.
4. Outbox `payroll.approved`. The disbursement module (D2 P4) handles it: it generates the bank sheet and computes the send date, or raises "Send now" if the date has passed.

From then on the DB triggers block every change ([P2 extras](../phase-2-payroll-inputs/payroll-extras.sql)).

**Locked view** (*CEO locked.png*): the green lock line "Approved by CEO on 5 Dec 2026, 4:10 PM" (or "by Imtiaz Ahmed on behalf of the CEO"), every input read-only, buttons disabled, the bank sheet status link.

## 6. Payroll register (P-09)

**Export register** (any status; `payroll.view`) produces an `.xlsx` via `documents:payroll.register`:
- sheet **Register**: one row per employee with code, name, department, designation, attendance snapshot, KPI, one column per line code (earnings, then deductions, then info), gross, deductions, net, pay method (Bank / Manual);
- a totals row;
- sheet **Changes**: every manual line and removal with who, when and reason;
- sheet **Flags**.

The title cell says "NOT APPROVED, DRAFT" until approved. After approval it shows "Approved by … on …".

## 7. Reconciliation (P-09)

Checked on Submit and on Approve (the action fails if any check fails), and shown as a "Checks" panel on the run:

| Check | Query (see [P2/03 §3](../phase-2-payroll-inputs/03-database.md)) |
|---|---|
| Item totals equal their active lines | item gross/deductions vs Σ active lines |
| Run totals equal Σ items | run gross/deductions/net vs Σ items |
| Everyone who should be paid has an item | eligible employees − items = ∅ |
| No item without a structure | items whose employee has no structure in the month |
| Bank-payable count + manual count = items | `pay_manually` split |
| Blocking flags = 0 | count |

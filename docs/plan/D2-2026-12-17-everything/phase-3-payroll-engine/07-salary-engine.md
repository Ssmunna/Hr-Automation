# D2 · P3 · 07 Salary Engine: Rules, Formulas, Worked Examples

Card P-05 (rules + pure functions) and P-06 (compute job). Every example below is a unit test fixture; P-05 is done when all of them pass. The numbers were checked with a reference implementation on 3 Dec 2026.

> **Placeholder rules.** These are the defaults from [decisions §4](../../00-decisions.md) plus the gaps filled below (marked **[confirm]**). HR's real rules replace them before the first real run on 2 Jan 2027. The Salary rules screen shows the amber banner "Placeholder rules. Confirm with HR before 2 Jan." while any rule in force has `is_placeholder = true`.

## 1. Engine shape

```
apps/api/src/modules/payroll/engine/
  context.js       buildContext(run, employee, inputs, structures, rules) → plain object, no DB access
  money.js         Decimal (decimal.js, ROUND_HALF_UP), roundTaka(x), prorate(amount, days, dim)
  rules/
    index.js       registry: type → { schema (Zod), defaults, summary(config), apply(ctx, config) }
    perDayRate.js  absence.js  late.js  attendanceAllowance.js  overtime.js  dps.js
    variableKpi.js  rounding.js  proration.js  pf.js  tax.js  festivalBonus.js  finalSettlement.js
  computeItem.js   computeItem(ctx, rulesSnapshot) → { lines[], flags[], gross, deductions, net }
  explain.js       calc JSON for each line (inputs, formula text, rule version)
```

- **Pure:** no clock, no database, no randomness. The same context and rules always give the same lines, which is what P-06 means by "recompute is deterministic".
- **Order** of evaluation: proration → structure earnings → attendance allowance → variable (KPI) → overtime → revenue share → absence → late → DPS → TDS → PF → flags.
- Each rule returns lines with `code`, `label`, `kind`, `source`, the raw Decimal amount and `calc`. **Rounding is applied per line** (whole taka, half up). Lines that round to 0 are dropped, but their `calc` is kept in the item's explanation, so HR can see why, for example, the allowance is missing.

## 2. Rules (placeholder configuration)

| Rule type | Config (Zod-validated) | Formula |
|---|---|---|
| `PER_DAY_RATE` | `{ components: ['FIXED','HOUSE_RENT'], divisor: 30 }` | per-day = Σ full monthly amounts of the components ÷ 30, from the structure in force on the **last employed day** of the month **[confirm]** |
| `PRORATION` | `{ basis: 'CALENDAR_DAYS' }` | factor per structure period = days of the period inside the employed range ÷ days in month |
| `ABSENCE_DEDUCTION` | `{ dayFactor: 1, includeUnpaidLeave: true }` | (absent + unpaid leave) × per-day × dayFactor |
| `LATE` | `{ latesPerDay: 3, dayFactor: 1, graceMinutes: 15 }` | ⌊late ÷ 3⌋ × per-day. Grace is used only for daily-log imports (P2) |
| `ATTENDANCE_ALLOWANCE` | `{ maxAbsent: 0, maxUnpaidLeave: 0, maxLate: 2, prorate: true }` | full (prorated) amount if absent ≤ 0, unpaid leave ≤ 0 and late ≤ 2; else 0 |
| `VARIABLE_KPI` | `{ capPercent: 100, prorate: true }` | prorated VARIABLE × min(KPI, 100) ÷ 100. No KPI → no line + MISSING_KPI |
| `OVERTIME` | `{ baseComponent: 'FIXED', divisor: 208, levels: { L1: 1.0, L2: 1.5, L3: 2.0 } }` **[confirm levels]** | hourly = full FIXED ÷ 208 × level rate; hours = min(attendance OT hours, structure max hours); only if the structure is overtime-eligible |
| `DPS` | `{ prorate: false }` **[confirm]** | full DPS amount every month the person is paid |
| `TAX` | `{ prorate: false }` | TDS = the employee's `tds_monthly` in force (set by HR) |
| `PF` | `{ employeePercent: 5, employerPercent: 5, baseComponent: 'FIXED' }` **[confirm %]** | only for `pf_enrolled` employees: employee share = prorated FIXED × 5 % (deduction); employer share = same base × 5 % (INFO line, not in net) |
| `ROUNDING` | `{ mode: 'HALF_UP', unit: 1, per: 'LINE' }` | each line rounded to whole taka |
| `FESTIVAL_BONUS`, `FINAL_SETTLEMENT` | see D2 P5 | off-cycle runs |

Other-earning components (e.g. Mobile allowance) are prorated like FIXED. Other-deduction components are taken in full, like DPS.

**Versioning:** a version applies to months starting on or after its `effective_from` (always a 1st). Each run stores the versions it used in `rules_snapshot`; recompute uses the snapshot ("Older payrolls keep the rule they were made with"). Before submitting, HR can choose **Recompute with current rules**, which refreshes the snapshot.

## 3. Worked examples (December 2026 has 31 days unless noted)

### A. Full month, overtime, revenue share (Riad Hossain)

Structure: Fixed 50,000 · Variable 10,000 · House rent 20,000 · Attendance allowance 3,000 · DPS 2,000 · overtime L1, max 20 h.
Attendance: present 21, late 2, paid leave 1, unpaid 0, absent 0, OT 6 h. KPI 82 %. Revenue share 1,000.

| Line | Working | Amount |
|---|---|---|
| Fixed salary | 50,000 × 31/31 | 50,000 |
| House rent | 20,000 × 31/31 | 20,000 |
| Attendance allowance | absent 0, unpaid 0, late 2 ≤ 2 → 3,000 | 3,000 |
| Variable salary (KPI 82%) | 10,000 × 82 % | 8,200 |
| Overtime, 6 hours | 50,000 ÷ 208 × 1.0 = 240.3846/h × 6 = 1,442.31 | 1,442 |
| Revenue share | entered by the CEO | 1,000 |
| DPS | full | − 2,000 |
| Late deduction | ⌊2 ÷ 3⌋ = 0 days | — |
| **Gross / Deductions / Net** | | **83,642 / 2,000 / 81,642** |

### B. Joins mid-month (Farhana Yasmin, joins 13 Dec)

Structure: Fixed 25,000 · Variable 5,000 · House rent 10,000 · Attendance allowance 2,000 · DPS 1,000. Employed 13–31 Dec = 19 days → factor 19/31.
Attendance: present 13, late 1, absent 0. KPI 85 %.

| Line | Working | Amount |
|---|---|---|
| Fixed salary | 25,000 × 19/31 = 15,322.58 | 15,323 |
| House rent | 10,000 × 19/31 = 6,129.03 | 6,129 |
| Attendance allowance | condition holds; 2,000 × 19/31 = 1,225.81 | 1,226 |
| Variable salary (KPI 85%) | 5,000 × 19/31 × 85 % = 2,604.84 | 2,605 |
| DPS | full (not prorated) | − 1,000 |
| **Gross / Deductions / Net** | | **25,283 / 1,000 / 24,283** |

Flag INFO `JOINED_MID_MONTH`: "Salary is prorated for 19 of 31 days." (The design PNG says "19 of 22 days"; the decision is calendar days, so the message says 31.)

### C. Absence and lates (Shahed Karim)

Structure: Fixed 40,000 · Variable 8,000 · House rent 16,000 · Attendance allowance 2,000 · DPS 1,500. Attendance: present 20, late 4, absent 1. KPI 75 %.
Per-day = (40,000 + 16,000) ÷ 30 = 1,866.67.

| Line | Working | Amount |
|---|---|---|
| Fixed / House rent | full | 40,000 / 16,000 |
| Attendance allowance | absent 1 > 0 → 0 (no line; explanation kept) | — |
| Variable salary (KPI 75%) | 8,000 × 75 % | 6,000 |
| Absence, 1 day | 1 × 1,866.67 | − 1,867 |
| Late deduction, 1 day | ⌊4 ÷ 3⌋ = 1 × 1,866.67 | − 1,867 |
| DPS | full | − 1,500 |
| **Gross / Deductions / Net** | | **62,000 / 5,234 / 56,766** |

### D. Missing KPI (Arif Chowdhury)

Structure: Fixed 30,000 · Variable 6,000 · House rent 12,000 · Attendance allowance 1,500 · DPS 1,000. Absent 1, late 1. No KPI entry.
Lines: Fixed 30,000 · House rent 12,000 · Absence 1 day − 1,400 · DPS − 1,000 → net 39,600, with **no variable line** and flag BLOCKING `MISSING_KPI` ("Blocks submit. Enter KPI by hand or pull again.").
After HR enters 90 % (manual, reason) and presses **Recompute employee**, the variable line 6,000 × 90 % = 5,400 appears, the flag resolves, and net becomes 45,000.

### E. KPI above 100 % is capped

Same structure as D, full attendance, KPI 120 %: Variable = 6,000 × min(120, 100) % = 6,000. The label shows the real value "Variable salary (KPI 120%)". The `calc` notes "capped at 100 %". Net 30,000 + 12,000 + 1,500 + 6,000 − 1,000 = **48,500**.

### F. Overtime above the cap

Structure: Fixed 41,600 · House rent 15,000 · overtime L2 (1.5), max 20 h. Attendance OT 26 h.
Hourly = 41,600 ÷ 208 × 1.5 = 300; paid hours = min(26, 20) = 20 → **6,000**. Flag INFO `OVERTIME_CAPPED`: "26 h recorded, 20 h paid (offer limit)".

### G. Salary change mid-month (Karim Uddin, January 2027 = 31 days)

Structure 1 until 15 Jan: Fixed 50,000 · Variable 10,000 · House rent 20,000 · Allowance 3,000 · DPS 2,000.
Structure 2 from 16 Jan: Fixed 55,000 · Variable 12,000 · House rent 22,000 · Allowance 3,000 · DPS 2,000. Full attendance, KPI 88 %.

| Line | Working | Amount |
|---|---|---|
| Fixed salary | 50,000 × 15/31 + 55,000 × 16/31 = 24,193.55 + 28,387.10 | 52,581 |
| House rent | 20,000 × 15/31 + 22,000 × 16/31 | 21,032 |
| Attendance allowance | 3,000 × 15/31 + 3,000 × 16/31 | 3,000 |
| Variable (KPI 88%) | (10,000 × 15/31 + 12,000 × 16/31) × 88 % = 11,032.26 × 0.88 | 9,708 |
| DPS | full, from the structure on the last day | − 2,000 |
| **Net** | | **84,321** |

Segments are combined per component before rounding (one line per component). `calc.segments` lists both. Flag INFO `STRUCTURE_CHANGED_MID_MONTH`.

### H. TDS and PF

Fixed 50,000 · House rent 20,000, `tds_monthly` 1,500, PF enrolled (5 % / 5 %).
Lines: Fixed 50,000 · House rent 20,000 · Tax (TDS) − 1,500 · Provident fund (5%) − 2,500 · *Provident fund, employer (5%) 2,500 (INFO, not in net)*. Net **66,000**. The pay slip shows the employer share in a separate "Employer contributions" box.

### I. Lates at the boundary

Fixed 30,000 · House rent 12,000 · Allowance 1,500 (per-day 1,400):
- **late 2**: allowance 1,500, no late deduction, net 43,500;
- **late 3**: allowance lost (3 > 2) and late deduction 1 day − 1,400, net **40,600**.

### J. Unpaid leave counts like absence

Same structure as I, unpaid leave 2: allowance lost (unpaid > 0), absence deduction 2 × 1,400 = − 2,800, net **39,200**. Paid leave never reduces pay.

### K. Negative net (joins on 28 Dec, absent 3 of 4 days)

Fixed 15,000 · House rent 6,000 · DPS 2,000. Factor 4/31.
Lines: Fixed 1,935 · House rent 774 · Absence 3 days − 2,100 · DPS − 2,000 → net **− 1,391**. Flag BLOCKING `NEGATIVE_NET`.
HR resolves it by editing a line with a reason (e.g. removing DPS for the first month). This example is also why "DPS not prorated" is marked **[confirm]**.

### L. Leaves on 10 Dec (monthly part only)

Fixed 30,000 · House rent 12,000 · Variable 6,000 · Allowance 1,500 · DPS 1,000. Employed 1–10 Dec (10/31). Present 7, KPI 80 %.
Fixed 9,677 · House rent 3,871 · Allowance 484 · Variable 1,548 · DPS − 1,000 → net **14,580**. Flag INFO `LEFT_MID_MONTH`. The settlement items (notice pay, leave encashment) are paid in a FINAL_SETTLEMENT run (D2 P5), not here.

### Rounding

1,866.50 → 1,867 · 1,866.49 → 1,866 · 1,866.6667 → 1,867. Each line is rounded once, so net = Σ rounded earnings − Σ rounded deductions, and the bank sheet uses net as is.

## 4. Who is in a monthly run

1. Structure periods overlap the month; joined on or before the last day; not separated before the first day.
2. Status ACTIVE or SEPARATED (separated within the month). PRE_JOINING employees are never included.
3. Employees with a separation in the month get their monthly part (example L); the settlement is a separate run.

## 5. Flags

| Code | Severity | Raised when | Resolved by |
|---|---|---|---|
| `MISSING_ATTENDANCE` | Blocking | no attendance summary for the month | import/add attendance → recompute employee |
| `MISSING_KPI` | Blocking | structure has VARIABLE > 0 and no KPI entry | pull or enter KPI → recompute employee |
| `NO_BANK_ACCOUNT` | Blocking | no active bank account | add the account (profile) → recompute employee, **or** HR "Pay manually this month" (reason) → `pay_manually = true` |
| `NEGATIVE_NET` | Blocking | net < 0 | line edits (reason) until net ≥ 0 |
| `NOT_JANATA` | Info | active account is not Janata | automatic `pay_manually = true` (Q29) |
| `JOINED_MID_MONTH`, `LEFT_MID_MONTH` | Info | employed days < days in month | — |
| `STRUCTURE_CHANGED_MID_MONTH` | Info | more than one structure period in the month | — |
| `OVERTIME_CAPPED` | Info | OT hours > max | — |

`Submit to CEO` and `Approve` are disabled while `blocking_flags > 0` (design: "Submit to CEO stays off until the 2 blocking flags are fixed").

## 6. Edge cases (also tests)

| # | Case | Expected |
|---|---|---|
| E1 | February 2027 (28 days), join 15 Feb | factor 14/28 |
| E2 | Join on the 1st | factor 1, no flag |
| E3 | Join and leave in the same month (5–20 Dec) | 16/31; both info flags |
| E4 | Half-day absence 0.5 | absence = 0.5 × per-day (rounded once) |
| E5 | Overtime-eligible but max hours null | treated as 0 h paid; info flag "No overtime limit set" (offer CHECK prevents this for new offers; imported staff may lack it) |
| E6 | KPI 0 % | variable line dropped (0), no flag |
| E7 | Structure with no VARIABLE | no KPI needed, no flag |
| E8 | Revenue share for someone not in the run | ignored, listed as a warning on the run ("Revenue share for SS-0099 not used") |
| E9 | Two structures where the later one has no HOUSE_RENT | per-day uses the last structure (no house rent) |
| E10 | Recompute after a manual edit | system lines regenerated; manual lines and removals kept (see P3/04 §3) |
| E11 | Same inputs, compute twice | identical lines and totals (deterministic) |
| E12 | Rule version published for next month while this month is in review | this month's snapshot unchanged |

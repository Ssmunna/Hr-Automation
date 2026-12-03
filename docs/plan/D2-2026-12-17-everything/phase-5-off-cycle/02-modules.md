# D2 · P5 · 02 Modules: Off-cycle Pay, Tax and PF

Cards X-01 … X-05 ([00-scope](../00-scope.md)). Day: Mon 14 Dec. Festival bonus, arrears and final settlement use the **same run → HR review → CEO approval → bank sheet → pay slips** pipeline as the monthly payroll (Q28). TDS and PF apply to monthly and off-cycle runs.

Design PNGs: *New run choose type*, *New run festival bonus*, *New run arrears*, *New run final settlement*, *Tax and PF*. Steps 3–4 of the wizard reuse *HR review* and *CEO review* ([design §8](../../design/00-design-implementation.md)).

> **Placeholder rules.** The bonus, arrears and settlement rules and the TDS amounts and PF percentages arrive from HR on Mon 14 Dec. Until then the values below are seeded as placeholders and marked **[confirm]**.

**No new tables.** `payroll.prisma` (P2) already has `RunType`, `payroll_runs.params`, line periods, `employee_tax_settings`, and the rule types `FESTIVAL_BONUS`, `PF`, `TAX`, `FINAL_SETTLEMENT`.

## 1. Run types (X-01)

| Type | Uniqueness | Who is in it | Lines | Pay date |
|---|---|---|---|---|
| MONTHLY | one live per month | [P3/07 §4](../phase-3-payroll-engine/07-salary-engine.md) | full engine | 10th of the next month (P4) |
| FESTIVAL_BONUS | any number; title must be unique per year | eligible ACTIVE employees on the cutoff date | BONUS (+ TDS if configured) | chosen in the wizard |
| ARREARS | any number | employees picked by HR | ARREARS lines with period + reason | chosen |
| FINAL_SETTLEMENT | one live per employee | one separated employee | SETTLEMENT lines | chosen |

A bonus run and a monthly run can exist in the same month (X-01 "done when"): the partial unique index only covers `type = 'MONTHLY'`.

**Pay date for off-cycle runs:** the bank sheet uses `params.payDate` at `bank.send_time`, moved to the previous working day when needed. The preview goes 2 days before (or immediately if that has passed). Hold, Send now and pay slips work as in P4.

**Wizard** (`/app/payroll/runs/new`, `payroll.prepare`, HR):
1. **Choose type** (*New run choose type.png*): Festival bonus · Arrears · Final settlement, each with a one-line description.
2. **Details**, per type (§2–§4), ending with **Create and compute**.
3. **HR review**, the same screen as monthly.
4. **CEO approval**, the same screen, then the bank sheet and pay slips.

Header: "Choose type → Details → HR review → CEO approval · Then bank sheet and pay slips".

## 2. Festival bonus (X-02)

**Rule `FESTIVAL_BONUS`** (placeholder **[confirm]**):

```json
{ "percent": 100, "baseComponent": "FIXED", "minServiceMonths": 6, "belowMin": "EXCLUDE",
  "deductTds": false, "includeProbation": true }
```

**Details step** (*New run festival bonus.png*):
- Festival name (e.g. "Eid-ul-Fitr 2027");
- service cutoff date;
- pay date;
- percent (default from the rule; can be changed for this run, with a reason);
- a preview list: eligible people, excluded people (with reason), total.

**Calculation** per employee:
- base = the FIXED amount in force on the cutoff date (not prorated);
- service = full months from the joining date to the cutoff date;
- if service ≥ minimum: BONUS = base × percent;
- if service < minimum: excluded (`belowMin: EXCLUDE`), or prorated by `service ÷ minServiceMonths` (`belowMin: PRORATE`);
- separated before the cutoff: excluded;
- rounding as usual.

| Example | Data | Result |
|---|---|---|
| B1 | Riad, Fixed 50,000, joined 2024, cutoff 1 Mar 2027 | BONUS 50,000 |
| B2 | Farhana, Fixed 25,000, joined 13 Dec 2026 → 2 full months at 1 Mar | EXCLUDE: not in the run (listed as "Below 6 months' service"). PRORATE: 25,000 × 2/6 = **8,333** |
| B3 | Arif, separated 15 Feb 2027 | not in the run |

No DPS, PF or attendance logic applies to bonus runs. TDS only if `deductTds = true` (then the bonus TDS is entered per employee on the review screen as a MANUAL_HR line, because the slab calculator is backlog).

## 3. Arrears (X-03)

**Details step** (*New run arrears.png*):
- Pick employees, then add lines per employee: component, period (month from/to), old amount, new amount, reason.
- The **calculator** suggests the amount, and HR can override it with a reason:
  - fixed-type components: (new − old) × days in the period ÷ days in the month, per month;
  - VARIABLE: (new − old) × that month's KPI from the approved run's item snapshot (capped at 100 %).
- Free-form arrears lines are allowed too (label + amount + period + reason), for example a missed overtime payment.

Lines get source ARREARS, `period_from`/`period_to`, and labels like "Arrears: Fixed salary, Jan 2027". They show on the register and on the pay slip with the period (X-03 "done when").

| Example | Situation | Lines |
|---|---|---|
| A1 | Karim's raise (Fixed 50k → 55k, House 20k → 22k, Variable 10k → 12k) approved in February, effective 1 Jan 2027; January was already approved at old amounts; January KPI 88 % | Fixed 5,000 · House rent 2,000 · Variable 2,000 × 88 % = 1,760 → **8,760** |
| A2 | Same raise effective 16 Jan (16 of 31 days) | Fixed 5,000 × 16/31 = **2,581** · House rent **1,032** · Variable 2,000 × 88 % × 16/31 = **908** → 4,521 |

Arrears are how past months are corrected after approval; approved runs never change. A salary revision dated inside an approved month is refused in the profile ([P1/04 §6](../phase-1-offer-onboarding/04-workflows.md)), with the message "Use an arrears run for the difference".

## 4. Final settlement (X-04)

**Separation** is recorded on the employee profile (HR, `employee.manage`): separation date (last working day), reason, notice served (days).
- The employee stays ACTIVE until that date. The daily job `employees.separate` (00:15) then sets SEPARATED.
- The login is disabled `separation.portal_days` (90) after the separation date, so the person can still download their final pay slips.

**Monthly part:** the monthly run for the separation month pays salary up to the separation date (engine example L). This happens automatically.

**Settlement run** (*New run final settlement.png*): pick a separated (or separating) employee, enter the settlement items and the pay date.

| Item | Placeholder rule **[confirm]** | Line |
|---|---|---|
| Leave encashment | days × per-day rate ((FIXED + HOUSE_RENT) ÷ 30) | earning SETTLEMENT |
| Notice pay (company asked to leave early) | days × per-day rate | earning |
| Notice shortfall (employee left without full notice) | days × per-day rate | deduction |
| Gratuity, other payable | amount entered | earning |
| Recoveries (advance, equipment) | amount entered + reason | deduction |
| DPS refund | not handled by SAF (bank product) **[confirm]** | — |

**Example S1:** Shahed Karim, Fixed 40,000 + House 16,000 → per-day 1,866.67, separated 20 Jan 2027.
- January monthly run pays 1–20 Jan.
- Settlement: leave encashment 5 days = **9,333**; notice pay 0; recovery "laptop charger" − 3,000.
- **Net 6,333**.

After the settlement run is COMPLETED (bank sheet sent and the slip sent), the employee profile shows "Settled on …". The employee is excluded from every later monthly run because the separation date is before those months (X-04 "done when").

## 5. Tax (TDS) and PF (X-05)

**Screen** (*Tax and PF.png*, at `/app/payroll/tax-pf`, HR with `salary_rule.manage`):
- **PF rule card**: employee %, employer %, base component, effective month. These are the `PF` rule versions (P3), placeholder 5 % / 5 % **[confirm]**.
- **Employee table**: code, name, TDS per month (BDT), PF enrolled (toggle), effective from, note.
- Editing creates a new `employee_tax_settings` row from a chosen month, so history is kept.
- **Bulk upload** (CSV `employee_code, tds_monthly, pf_enrolled, effective_from`) uses the import wizard.

**Engine** ([P3/07 §2](../phase-3-payroll-engine/07-salary-engine.md), example H):
- **TDS** = the `tds_monthly` in force for the run month, as a deduction (not prorated).
- **PF**, for enrolled employees: the employee share is a deduction (prorated FIXED × %). The employer share is an INFO line (X-05 "done when": recorded, not deducted).
- **Off-cycle:** bonus TDS only if configured (§2). Arrears and settlement have no PF/TDS unless HR adds a MANUAL_HR line.

The pay slip shows TDS and PF under Deductions, and the employer PF note under the table.

**Yearly tax certificate:** backlog. The data needed (TDS per month per employee) is already in the approved lines.

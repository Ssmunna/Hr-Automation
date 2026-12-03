# D2 · Everything Else Live: Thursday 17 December 2026

**Delivers everything after hiring.** This covers the offer, acceptance, enrollment, appointment letter, ID card and employee accounts. It also covers staff import, attendance, KPI, revenue share, the salary rule engine, the salary sheet with HR review and CEO approval, the bank sheet with preview, Hold and the scheduled send, pay slips, the employee portal, and off-cycle pay (festival bonus, arrears, final settlement, tax/PF).

The platform from D1 Phase 1 is reused as-is. Decisions: [../00-decisions.md](../00-decisions.md).

**Live on 17 Dec, first used for real on these dates:** offers immediately (including candidates selected 9–16 Dec); payroll on **2 Jan 2027** (December salary, checked against HR's manual sheet); bank email on **10 Jan 2027**; pay slips 5 h after it; the festival bonus before Eid-ul-Fitr (~March 2027).

## 1. Scope

| # | Feature | Phase | Notes / decisions |
|---|---|---|---|
| 1 | CEO offer form (after Select): employment type (contractual / probationary / internship), full- or part-time, training yes/no + dates, designation, fixed, variable, house rent, attendance allowance, overtime yes/no + level or max hours, DPS, other components, **auto total**, joining date. Admin can add fields | P1 | Dynamic form with fixed core fields |
| 2 | Offer email scheduled 10 h after submit (holdable, quiet hours), with Accept / Decline; 3-day deadline, daily reminder; decline/expiry → HR + CEO | P1 | Q10 |
| 3 | Enrollment form after Accept, prefilled from the application: photo, blood group, Janata Bank details (encrypted), emergency contact, NID, other fields; HR review and lock | P1 | Q9, Q45 |
| 4 | Appointment letter = email from a template chosen by department and role, merge fields from offer + enrollment + application; print view; HR sends | P1 | Q22 |
| 5 | Employee record + employee code; salary structure from the offer, effective from the joining date; login invite on the joining date | P1 | — |
| 6 | ID card queue for Marketing: list, bulk select, CSV + photo ZIP export, bulk "done", email to employee | P1 | Q23 |
| 7 | EZ HR CSV export of new employees | P1 | Q9 |
| 8 | Existing staff import from Excel/CSV (employee, department, salary components, bank account) with error report | P2 | Q27 |
| 9 | Attendance import (file upload with admin column mapping; API later), monthly job on the 2nd at 10:00, manual corrections with reason | P2 | Q7 |
| 10 | KPI: pull from the tracker API (contract in decisions §4) or upload/manual entry; missing → flagged | P2 | Q6, Q26 |
| 11 | Revenue share: manual entry by users with `payroll.revenue_share.set` | P2 | Q6 |
| 12 | Salary components and rule engine (configurable; placeholder rules until HR's real rules arrive) | P3 | Q24, Q25 |
| 13 | Payroll run: compute per employee (present, late, paid/unpaid leave, absence, allowance/penalty, overtime, KPI variable, revenue share, DPS, proration, rounding), flags | P3 | Worked examples in P3 docs |
| 14 | HR review: edit/add/remove lines with reason; submit to CEO | P3 | — |
| 15 | CEO review: Others addition / Others deduction with mandatory reason; approve; daily reminder from the 2nd until approved; delegation (CEO sets a delegate) | P3 | Q44 |
| 16 | Approved run locked (DB triggers); payroll register; reconciliation checks | P3 | — |
| 17 | Bank template column mapping (admin); bank sheet `.xlsx`, rounded, password-protected; employees without a Janata account flagged and excluded (paid manually) | P4 | Q29, Q30 |
| 18 | Preview to HR + CEO 2 days before, Hold; send on the 10th at 10:00 (previous working day if weekend/holiday); approval after the date → "Send now" | P4 | Q8 |
| 19 | Pay slips: PDF with password (employee code + birth year), emailed 5 h after the bank email; employee portal with pay-slip history and profile | P4 | Q31, Q32 |
| 20 | Off-cycle runs using the same approval → bank sheet → pay slip pipeline: **festival bonus**, **arrears**, **final settlement** | P5 | Q28; rules are placeholders until HR confirms |
| 21 | **Tax (TDS) and PF** deductions in monthly and off-cycle runs | P5 | Placeholders: TDS = per-employee monthly amount set by HR; PF = configurable employee % and employer % of fixed salary. **[confirm]** |
| 22 | November parallel run against HR's manual sheet; E2E payroll tests; UAT; go-live | P6 | — |

**Not in D2 (backlog after 17 Dec):** Facebook auto-post (Q48), EZ HR API sync (when EZ HR offers one), income-tax slab calculator (until then TDS is entered by HR), Bangla templates.

## 2. Phases and task cards

**UI cards follow the finished design:** read [../design/00-design-implementation.md](../design/00-design-implementation.md) and open the PNGs listed for the card in its §9.

Detail files are written: P1, P2 and P4 have `02-modules`, `03-database` (+ `.prisma` + extras SQL), `04-workflows`, `05-notifications`, `06-api`, `08-test-cases`. P3 has the same minus `03-database` (no new tables), plus **[07-salary-engine.md](phase-3-payroll-engine/07-salary-engine.md)** with 12 worked examples and edge cases. P5 has no new tables (its two indexes are in P2's extras). P6 has `08-e2e-tests`, `09-parallel-run`, `10-uat-go-live`. All payroll tables are in [phase-2-payroll-inputs/payroll.prisma](phase-2-payroll-inputs/payroll.prisma) so parallel cards don't collide.

### P1 · Offer & onboarding: `phase-1-offer-onboarding/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| O-01 | Onboarding schema: offers, offer lines, employees, profiles, bank accounts (encrypted), enrollments, ID cards, salary components, salary structures (`onboarding.prisma` + extras) | D1 | 3 | Migration applies; salary periods cannot overlap (exclusion) |
| O-02 | CEO offer form + total calculation + edit until sent; offer scheduled action (10 h); offers list with all 8 statuses; HR/CEO can hold or cancel the scheduled offer (reason) | O-01 | 4 | Total = earnings − deductions (design); offer at 14:00 → sent 09:00 next day |
| O-03 | Offer response page (Accept/Decline), deadline + reminders, expiry job, notifications | O-02 | 3 | Expired link → 410; decline notifies HR + CEO |
| O-04 | Enrollment form (prefilled), photo/blood group/bank, HR review + lock, EZ HR CSV export | O-03 | 4 | Bank number stored encrypted, shown as last 4 |
| O-05 | Appointment-letter templates per department/role, merge fields, print view, HR send | O-04 | 3 | Engineering/backend template chosen over default |
| O-06 | Employee creation, employee code, salary structure effective on joining date, login invite on joining date | O-04 | 3 | Employee not in any payroll before joining date |
| O-07 | ID card queue, bulk export (CSV + ZIP), bulk done, employee email | O-04 | 3 | Marketing sees only ID-card fields |

### P2 · Payroll inputs: `phase-2-payroll-inputs/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| P-01 | Payroll schema: imports, attendance days/summaries, KPI and revenue-share snapshots, runs, items, lines, approvals, rules (`payroll.prisma` + extras) | O-01 | 4 | One live run per month; one value per employee per month |
| P-02 | Staff import (Excel/CSV): template download, validation report, commit | P-01 | 4 | Bad rows listed with reasons; good rows created with structures + encrypted bank accounts |
| P-03 | Attendance import: column-mapping UI, parser, summary per employee, corrections with reason; monthly job | P-01 | 5 | Re-import replaces the month's data idempotently |
| P-04 | KPI pull (tracker API) + upload/manual entry + flags; revenue share manual entry (permission) | P-01 | 3 | Missing employee → flagged, not 0 |

### P3 · Payroll engine & approval: `phase-3-payroll-engine/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| P-05 | Rule engine: rule types with Zod configs, versioning, placeholder rules seeded; pure calculation functions | P-01 | 6 | Every worked example and edge case in the P3 doc passes |
| P-06 | Compute run job: lines with source, proration, flags, totals, rules snapshot | P-05, P-03, P-04 | 4 | Recompute is deterministic; cached net = sum of active lines |
| P-07 | HR review screen: register, line edit/add/remove with reason, flags panel, submit to CEO | P-06 | 5 | Removed lines kept with reason; audit rows |
| P-08 | CEO screen: Others addition/deduction with reason, approve (Idempotency-Key), reminders from the 2nd, delegation UI | P-07 | 4 | Approve with open flags → blocked; delegate approval audited "on behalf of CEO" |
| P-09 | Lock triggers after approval; payroll register export; reconciliation queries | P-08 | 2 | Any change to an approved run → DB error |

### P4 · Disbursement & pay slips: `phase-4-disbursement/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| B-01 | Disbursement schema: bank templates, bank sheets, rows, pay slips (`disbursement.prisma`) | P-01 | 2 | One live bank sheet per run |
| B-02 | Bank template mapping UI; bank sheet `.xlsx` generation, rounding, password; exclusions + "paid manually" | B-01, P-09 | 5 | Sheet total = sum of rounded nets of included employees |
| B-03 | Send-date calculation, preview (D-2), Hold/Resume, scheduled send to bank email, late approval → Send now | B-02 | 4 | 10th on Saturday → sent Thursday; held sheet never sends |
| B-04 | Pay-slip PDF (Puppeteer + qpdf password), scheduled 5 h after bank send, email | B-03 | 4 | PDF opens only with `CODE-YEAR` |
| B-05 | Employee portal (mobile, bottom tabs): profile with ID-card status, pay-slip history download, inbox | B-04 | 3 | Employee sees only own slips |

### P5 · Off-cycle pay: `phase-5-off-cycle/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| X-01 | Run types (MONTHLY, FESTIVAL_BONUS, ARREARS, FINAL_SETTLEMENT) in schema and pipeline; unique rules per type | P-09, B-03 | 3 | A bonus run and a monthly run can coexist in one month |
| X-02 | Festival bonus: eligibility (min service months) and amount rule (% of fixed), placeholders configurable | X-01 | 3 | Joiner with < min months → excluded or prorated per setting |
| X-03 | Arrears: lines per employee referencing the period they correct, with reason | X-01 | 2 | Shows in register and pay slip with period |
| X-04 | Final settlement: separation date, prorated salary, configurable items (notice pay, leave encashment, deductions) as lines | X-01 | 3 | Employee status SEPARATED after payment; no later monthly runs |
| X-05 | Tax (TDS) and PF: per-employee TDS amount, PF % employee/employer, applied in monthly and off-cycle runs, shown on pay slip | P-05 | 3 | PF employer share recorded but not deducted from net |

### P6 · Test, parallel run & launch: `phase-6-test-launch/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| T-01 | Playwright E2E: offer → enrollment → letter → ID card; payroll month → approval → bank sheet → pay slips; one bonus run (fake clock) | all | 4 | Green on CI |
| T-02 | November parallel run: import staff + November attendance + KPI, compute, `payroll:compare` script vs HR's manual sheet line by line, fix rules; [09-parallel-run](phase-6-test-launch/09-parallel-run.md) | P-09 | 4 | Differences explained or fixed; signed by HR |
| T-03 | UAT with HR and CEO; production configuration (`rules:export/import`, bank template, bank email, settings); deploy tag `d2.0.0`; [10-uat-go-live](phase-6-test-launch/10-uat-go-live.md) | T-01, T-02 | 3 | Smoke test on production; selected candidates from 9–16 Dec moved into SAF offers |

**D2 effort:** P1 23 h + P2 16 h + P3 21 h + P4 18 h + P5 14 h + P6 11 h = **≈ 103 h** in 6 working days (16 Dec is Victory Day, used as buffer). That requires parallel Claude sessions every day, as in D1.

## 3. Day plan

| Day | Work (parallel sessions shown with ·) | Exit check that night |
|---|---|---|
| Wed 9 Dec (pm) | O-01 · P-01 · B-01 (schemas, so later cards don't collide) | Migrations apply on staging |
| Thu 10 Dec | P1: O-02 → O-03 · O-04 → O-05 · O-06 · O-07 | Offer → accept → enrollment → letter on staging |
| Fri 11 Dec | P2: P-02 · P-03 · P-04 · P3: P-05 | Staff imported; attendance and KPI loaded for November |
| Sat 12 Dec | P3: P-06 → P-07 · P-08 · P-09 | November run computed, reviewed, approved on staging |
| Sun 13 Dec | P4: B-02 → B-03 · B-04 → B-05 | Bank sheet previewed, sent to the staging inbox; pay slips sent 5 h later (fake clock) |
| Mon 14 Dec | P5: X-01 → X-02 · X-03 · X-04 · X-05 | Bonus run end-to-end on staging |
| Tue 15 Dec | P6: T-01 · T-02 (with HR) | Parallel-run differences listed |
| Wed 16 Dec | Victory Day: buffer for fixes from T-02 only | — |
| **Thu 17 Dec** | T-03: UAT, production config, deploy, **go-live** | Production smoke test passed |

## 4. Acceptance (what HR and the CEO check on 17 Dec)

1. The CEO fills the offer for a selected candidate; the total adds up. The email arrives 10 h later (or at 09:00 if that falls at night) with Accept/Decline.
2. The candidate accepts and completes enrollment. HR sees the bank number masked, sends the appointment letter (department/role template), and exports the EZ HR CSV.
3. Marketing bulk-exports ID-card data and marks the cards done; employees get "ID card ready".
4. HR imports the existing staff Excel; errors are listed per row.
5. November parallel run: SAF figures match HR's manual sheet, or every difference is explained.
6. HR edits a line with a reason. The CEO adds an "Others addition" with a reason and approves. After that, nothing in the run can change.
7. The bank sheet preview reaches HR and the CEO, and the file opens only with its password. Hold stops the send. The send date moves to Thursday when the 10th is a Saturday.
8. Pay slips arrive 5 h after the bank email and open with `CODE-YEAR`. Employees see their history in the portal.
9. A festival-bonus run and a final settlement run go through the same approval → bank sheet → pay slip path.
10. A delegate approves on the CEO's behalf during a delegation; the audit log shows it.

## 5. Inputs needed for D2

Any input that is late ships as a placeholder, which must be corrected before the first real run (2 Jan).

| Input | From | Needed by |
|---|---|---|
| Offer email and appointment-letter wording per department/role | HR | Thu 10 Dec |
| Real salary rules (late, allowance/penalty, leave, overtime levels, DPS, rounding) or the current salary Excel with formulas | HR | Thu 10 Dec |
| Existing staff Excel (components + Janata accounts) | HR | Fri 11 Dec |
| EZ HR attendance export sample (November) | HR | Fri 11 Dec |
| Tracker KPI API live per contract | Munna | Fri 11 Dec |
| Janata Bank sheet template, bank email address, password hand-over method | HR / Accounts | Sat 12 Dec |
| Festival bonus, arrears, final settlement rules; TDS amounts and PF percentages | HR | Mon 14 Dec |
| November manual salary sheet for the parallel run | HR | Tue 15 Dec |
| HR and CEO available for UAT | HR, CEO | Thu 17 Dec morning |

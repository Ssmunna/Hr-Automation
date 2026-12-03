# D2 · P6 · 08 End-to-End Tests (T-01)

Same harness as D1 ([D1/P6/08](../../D1-2026-12-09-hiring/phase-6-test-launch/08-e2e-tests.md)): Playwright, fake mailer, fake tracker, shared fake clock, `jobs.drain()`. The D2 demo seed adds:
- 10 employees with structures, bank accounts and tax settings: one without an account, one non-Janata, one joining mid-month, one separating;
- November attendance and KPI files as fixtures;
- placeholder rules;
- the default bank template.

| ID | Scenario | Asserts |
|---|---|---|
| E2E-D2-01 | **Offer → enrollment → letter → ID card.** CEO selects (D1 flow) → offer form, total 82,500 → submit at 14:00 → `clock` to 09:00 next day → candidate accepts → enrollment with photo, blood group, bank, birth date → HR approves → letter sent (Engineering variant) → Marketing exports and marks done → joining date → employee ACTIVE + invite | Email order and contents; `SS-` code; bank masked everywhere; Marketing JSON has only ID-card fields; employee not in any run before joining |
| E2E-D2-02 | **Monthly payroll.** 2 Jan 10:00 job → upload attendance (saved mapping) → KPI pull with 1 missing → compute → flags (missing KPI, no account) → enter KPI manually + "Pay manually" → HR edits a line → submit → CEO adds Others addition → approve | Totals equal engine examples for the seeded people; after approval every edit is refused; register export matches |
| E2E-D2-03 | **Bank sheet and pay slips.** After E2E-D2-02 → preview on Thu 7 Jan 09:00 → HR holds then CEO resumes → send Sun 10 Jan 10:00 → slips at 15:00 → employee downloads from the portal | One bank email (fake mailer) with the encrypted file; password not in any email; excluded person marked paid manually; slips open with `CODE-YEAR`; run COMPLETED |
| E2E-D2-04 | **Late approval.** Approve on 11 Jan | SEND_NOW_REQUIRED; CEO reminder; Send now → sent |
| E2E-D2-05 | **Delegate.** CEO delegates `payroll.approve` + `bank_sheet.release` 5–12 Jan → delegate approves and resumes a held sheet | Banner; audit "on behalf of CEO"; after the end date → 403 |
| E2E-D2-06 | **Festival bonus.** New run → bonus 100 % with cutoff and pay date → review → approve → bank sheet on the pay date → slips | Coexists with the monthly run; excluded joiner listed |
| E2E-D2-07 | **Final settlement.** Record separation → January monthly run includes days to the separation date → settlement run with leave encashment + recovery → approve → paid | Not in the February run; login disabled after 90 days (fake clock) |
| E2E-D2-08 | **Bridge.** Offer recorded as already accepted on 12 Dec | Enrollment invite sent; no duplicate offer email |
| E2E-D2-09 | **Permissions.** Admin opens payroll; supervisor opens an employee's salary tab; employee A downloads B's slip | 403 / 403 / 404 |

CI budget: ≤ 10 minutes for D1 + D2 E2E together (parallel workers).

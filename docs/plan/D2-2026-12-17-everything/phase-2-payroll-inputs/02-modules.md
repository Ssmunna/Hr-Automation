# D2 · P2 · 02 Modules: Payroll Inputs

Cards P-01 … P-04 ([00-scope](../00-scope.md)). Day: Wed 9 Dec (P-01) and Fri 11 Dec. Gets everything the payroll engine needs into SAF: existing staff with salaries and bank accounts, monthly attendance from EZ HR, KPI from the tracker, and revenue share from the CEO.

Design PNGs: *Staff import upload*, *Staff import match columns*, *Staff import errors*, *Staff import confirm*, *Attendance*, *Attendance correct*, *KPI*, *Revenue share (CEO)*.

## 1. Modules

| Module | Owns | Purpose |
|---|---|---|
| `imports` | `data_imports`, `import_mappings` | Shared upload → map columns → validate → confirm → commit wizard for staff, attendance and KPI files; stored error report |
| `staff-import` | — (writes `employees`, `salary_structures`, `employee_bank_accounts`, `employee_tax_settings`) | Existing staff Excel/CSV (Q27) |
| `attendance` | `attendance_days`, `attendance_summaries` | EZ HR export import, monthly summary per employee, manual corrections with reason |
| `kpi` | `kpi_entries` | Tracker pull (decisions §4 contract), upload, manual entry, missing list |
| `revenue-share` | `revenue_share_entries` | Monthly amounts entered by `payroll.revenue_share.set` holders (CEO by default) |
| `payroll` (schema only in P2) | runs, items, lines, flags, rules | The engine and screens are P3. P-01 lands the whole `payroll.prisma` so P2–P5 cards don't collide |

## 2. Import wizard (shared)

Four steps, drawn in the staff-import PNGs and reused for attendance and KPI:

| Step | Screen | What happens |
|---|---|---|
| 1 Upload | *Staff import upload.png* | `.xlsx` or `.csv` ≤ 20 MB; "Download template" (staff, KPI). The first sheet is read; the first non-empty row is the header |
| 2 Match columns | *Staff import match columns.png* | Each file column → a SAF field (select), with required fields marked. If a saved mapping exists for the same header (sha256 of normalised header names), it is applied automatically and the step shows "Using the mapping saved on 2 Dec" |
| 3 Check | *Staff import errors.png* | Rows parsed and validated. Table of errors (row, column, value, message); counts "38 ready · 4 with errors". **Download error report** (`.xlsx`: the original rows plus an "Error" column). Fix the file and upload again, or continue with the good rows |
| 4 Confirm | *Staff import confirm.png* | Summary of what will change ("38 employees will be created · 4 rows skipped"), then **Import**. The commit runs in one transaction per import; the import row becomes COMMITTED |

Files go through the normal `files` module (MinIO, magic-byte check). Parsing uses `exceljs` (streaming reader). Dates accept `YYYY-MM-DD`, `DD/MM/YYYY` and Excel serial dates; numbers accept thousands separators.

## 3. Existing staff import (P-02)

**Who:** HR (`employee.manage` + `payroll.view`).

**Template columns** (the downloadable template has these headers and one sample row):

| Group | Columns | Rules |
|---|---|---|
| Identity | `employee_code`, `full_name`, `email`, `phone`, `birth_date`, `father_name`, `address`, `blood_group` | code `SS-####` and unique; email unique (employees and staff users); phone normalised to E.164 |
| Job | `department_code`, `designation`, `contract_type` (PERMANENT/PROBATIONARY/CONTRACTUAL/INTERNSHIP), `work_hours`, `joining_date` | department must exist |
| Salary | one column per active component code: `FIXED`, `VARIABLE`, `HOUSE_RENT`, `ATTENDANCE_ALLOWANCE`, `DPS`, plus any other component codes; `overtime_eligible`, `overtime_max_hours`, `overtime_level`; `salary_effective_from` | amounts ≥ 0; `salary_effective_from` defaults to setting `import.salary_effective_from` (2026-11-01, so the November parallel run works) |
| Bank | `bank_name`, `is_janata`, `branch`, `routing_number`, `account_name`, `account_number` | digits only, 10–17; a duplicate account number (blind index) is an error. Blank bank columns → no account → "No bank account" flag in payroll |
| Tax/PF | `tds_monthly`, `pf_enrolled` | defaults 0 / false |

**Commit**, for each good row:
- an employee with `source = IMPORTED`, status ACTIVE (or PRE_JOINING if `joining_date` is in the future);
- a salary structure (source IMPORT);
- the bank account (encrypted);
- tax settings effective from `salary_effective_from`.

After the commit, `employee_code_seq` is moved past the highest imported number.

- Existing employee codes are reported as errors ("SS-0007 already exists; edit it on the profile"). The import only creates employees. This keeps the import safe to repeat after fixing the file.
- No portal logins are created on import. HR sends them later with **Invite to portal** (bulk action on Employees), which creates EMPLOYEE users and invite emails. This avoids emailing all staff before go-live.

## 4. Attendance (P-03)

**Screen** (*Attendance.png*, at `/app/payroll/attendance`, `attendance.import`):
- Month select.
- **Upload EZ HR export**, with "Last import 2 Dec, 6:10 PM. Column mapping is saved for next month."
- Table per employee: present days, late days, paid leave, unpaid leave, absent days, overtime hours, **Correct**.
- Import history (file, rows, time, by).

**Formats** (chosen in step 2):

| Format | Rows | Mapped fields | Summary |
|---|---|---|---|
| Monthly summary (default) | one per employee | employee code, present, late, paid leave, unpaid leave, absent, overtime hours | taken as is |
| Daily log | one per employee per day | employee code, date, status (mapping of the file's values to PRESENT/ABSENT/PAID_LEAVE/UNPAID_LEAVE/WEEKEND/HOLIDAY), in time, out time, overtime minutes | late = in time after `office_start + grace` (LATE rule grace, D2 P3); counts per status; overtime hours = Σ minutes / 60 |

The real EZ HR export sample arrives on Fri 11 Dec. Until then both formats are built and tested on fixtures, and the saved mapping makes either work without code changes.

**Validation:**
- the employee code exists and the employee was employed in that month;
- numbers ≥ 0;
- present + paid leave + unpaid leave + absent ≤ days in month;
- daily-log dates fall inside the month;
- employees missing from the file are listed as a warning. In payroll they get the MISSING_ATTENDANCE flag (blocking).

**Commit** replaces the month: all `attendance_summaries` of that month with source IMPORT are replaced in one transaction, previous imports become REPLACED, and daily rows of the month are replaced.
- If manual corrections exist for the month, the confirm step warns "3 manual corrections will be replaced".
- Re-running the same file gives the same result (P-03 "done when").

**Blocked** when the month's MONTHLY run is in CEO_REVIEW or later (`INVALID_STATE`: "December payroll is with the CEO. Ask HR to pull it back first"). In HR_REVIEW, the import is allowed and the run shows "Inputs changed since compute. Recompute".

**Correct** (*Attendance correct.png*): a drawer with the six numbers and a required **reason**. It saves `is_corrected = true` and writes an audit row with before/after and the reason. The same lock rule applies.

**Monthly job** (`payroll.monthly_start`, day `payroll.attendance_day` = 2 at 10:00 Dhaka): creates the MONTHLY run for the previous month (DRAFT), starts the KPI pull, and opens reminder `payroll.attendance` for HR ("Upload November attendance from EZ HR"). The reminder closes when an attendance import for that month is committed. When EZ HR offers an API, this job calls it instead (adapter `integrations/ezhr`, not built in D2).

## 5. KPI (P-04)

**Screen** (*KPI.png*, at `/app/payroll/kpi`, `kpi.manage`):
- Month select.
- **Pull from tracker** with the last pull status ("Last pulled 3 Dec, 9:00 AM. 40 of 42 people found.").
- Table: employee, KPI %, source badge (Tracker · Manual · Upload).
- Missing rows highlighted amber, "Missing from tracker · Reason required to enter it by hand", with **Enter manually**.
- **Upload KPI file** (template `employee_code, kpi_percent`).

**Pull** (`integrations/tracker`, contract in [decisions §4](../../00-decisions.md)): `GET /api/saf/v1/kpi?month=YYYY-MM` with `X-API-Key` (encrypted credential).
- Validate the response with Zod.
- Upsert `kpi_entries` with source API for every known `employeeCode`.
- **Manual entries are not overwritten.** If the tracker now has a value for someone entered by hand, the row shows "Tracker has 87%. Use it?".
- Unknown codes are recorded in `integration_sync_runs` and shown under the table ("2 codes from the tracker don't match any employee: SS-0999, SS-1004").
- Timeouts and 5xx are retried 3× (backoff). A failure triggers `integration.failed` to the Admin and `payroll.kpi_missing` to HR.

**Missing ≠ 0** (Q26): an employee without a KPI entry gets MISSING_KPI (blocking) in the run. The variable salary line is not created until a value exists.

**Manual entry:** value 0–1000 (2 decimals) plus a reason (≥ 5 characters). Values above 100 are stored as given and capped by the VARIABLE_KPI rule.

Locks are as for attendance.

## 6. Revenue share (P-04)

**Screen** (*Revenue share (CEO).png*, at `/app/payroll/revenue-share`, `payroll.revenue_share.set`; CEO by default, other users only if the role is granted):
- Month select; employee search; an amount (BDT) and note per employee; a running total; Save.
- Amounts become `REVENUE_SHARE` earning lines in the month's run.
- HR can view the screen (`payroll.view`) but not edit it.
- Editing is locked once the month's MONTHLY run is APPROVED. Changes while the run is in review show the recompute banner.

## 7. Settings added

| Key | Default |
|---|---|
| `payroll.attendance_day` / `payroll.attendance_time` | 2 / 10:00 |
| `payroll.office_start` | 09:00 (for daily logs) |
| `import.salary_effective_from` | 2026-11-01 |
| `tracker.base_url`, `tracker.api_key` (encrypted credential) | set by Munna |
| `tracker.timeout_ms` | 15000 |

# D2 · P5 · 05 Notifications, Reminders, Jobs

Off-cycle runs reuse every payroll and disbursement event from P3 and P4: `payroll.ready_for_review`, `payroll.approval_requested`, `payroll.approved`, `bank_sheet.*`, `payslip.sent`. The only differences are the variables: `run.title` (e.g. "Eid-ul-Fitr bonus 2027") and `run.type`.

## 1. Events added

| Event | Audience → channels | Trigger | Variables |
|---|---|---|---|
| `employee.separation_recorded` | HR → A | separation saved | `employee.fullName`, `separationDate`, `actionUrl` |
| `employee.separated` | HR → A | separation job | `employee.fullName`, `employee.code` |
| `settlement.completed` | HR, CEO → A | settlement run COMPLETED | `employee.fullName`, `net`, `actionUrl` |

The pay slip email for off-cycle runs uses the same `payslip.sent` template. Its subject and first line switch on `run.type` with the `ifEquals` helper, e.g. `{{#ifEquals run.type "FINAL_SETTLEMENT"}}Your final settlement from Second Source{{else}}Your pay slip for {{month.label}}{{/ifEquals}}`. The seed template already contains both texts.

## 2. Reminders

| Kind | Opened | Recipients | Closed |
|---|---|---|---|
| `settlement.create` | separation recorded | HR users | settlement run created |

## 3. Jobs

| Job | Schedule | Idempotency |
|---|---|---|
| `employees.separate` | 00:15 daily | conditional UPDATE `status = 'ACTIVE' AND separation_date < today` |
| `users.disable_separated` | 00:20 daily | disables logins `separation.portal_days` after the separation date; revokes sessions |

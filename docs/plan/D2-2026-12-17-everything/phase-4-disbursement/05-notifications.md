# D2 · P4 · 05 Notifications, Reminders, Scheduled Actions

## 1. Events

| Event | Audience → channels | Trigger | Variables (besides globals) |
|---|---|---|---|
| `bank_sheet.generated` | HR → A | sheet generated | `run.title`, `sendAt`, `includedCount`, `excludedCount`, `total`, `actionUrl` |
| `bank_sheet.preview` | HR, CEO → E (file attached), A | preview time | `run.title`, `sendAt`, `bankEmail`, `includedCount`, `total`, `excluded[] {name, amount, reason}`, `actionUrl` |
| `bank_sheet.held` / `bank_sheet.resumed` | HR, CEO → A | hold / resume | `run.title`, `by.name`, `reason?` |
| `bank_sheet.send_now_required` | CEO (+ delegate) → E, A, T | approval after send date | `run.title`, `total`, `actionUrl` |
| `bank_sheet.sent` | BANK → E (file attached) · HR, CEO → A | send | `month.label`, `includedCount`, `total`, `totalInWords`, `company.*`, `contact.name`, `contact.phone` |
| `bank_sheet.failed` | HR, CEO, ADMIN → E, A | final failure | `run.title`, `error`, `actionUrl` |
| `payslip.sent` | EMPLOYEE → E (PDF attached) | `payslips.send` | `employee.firstName`, `month.label`, `passwordHint` ("your employee code and birth year, for example SS-0114-1995"), `portal.url` |
| `payslip.failed` | HR → A | generation/send failure | `employee.fullName`, `error`, `actionUrl` |
| `payroll.completed` | HR, CEO → A | run COMPLETED | `run.title`, `sentCount`, `failedCount`, `actionUrl` |

`bank_sheet.sent` is the only event with audience BANK. Its recipient comes from the active bank template, not from user records. The template text is plain and formal, and the password never appears in any template; the publish check blocks the variable `bank.password` everywhere.

## 2. Reminders

| Kind | Opened | Recipients | Closed |
|---|---|---|---|
| `bank_sheet.send_now` | SEND_NOW_REQUIRED | CEO + delegates with `bank_sheet.release` | sent / held |
| `bank_sheet.on_hold` | sheet held | CEO (to resume) | resumed |

## 3. Scheduled actions

| Type | run_at | Holdable | Idempotency key | Processor guard |
|---|---|---|---|---|
| `bank_sheet.preview` | `preview_at` | ✓ (with the sheet) | `bank_sheet.preview:<sheetId>` | sheet GENERATED |
| `bank_sheet.send` | `send_at` | ✓ (with the sheet) | `bank_sheet.send:<sheetId>` | sheet SCHEDULED/PREVIEW_SENT; `sent_at` null under row lock |
| `payslips.send` | bank `sent_at` + 300 min (quiet hours → 09:00) | ✓ (HR) | `payslips.send:<runId>` | sheet SENT |

## 4. Documents queue

| Job | Concurrency | Notes |
|---|---|---|
| `bank_sheet.xlsx` | 1 | decrypts accounts in memory; writes to tmpfs; encrypts with xlsx-populate; uploads; deletes the temp file in `finally` |
| `payslip.pdf` | 2 (Chromium memory) | one shared browser; restarted every 200 PDFs |

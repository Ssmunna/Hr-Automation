# D2 · P4 · 06 API: Disbursement & Pay Slips

Conventions: [P1/04 §4](../../D1-2026-12-09-hiring/phase-1-foundation/04-backend-structure.md).

## 1. Bank template (`bank_template.manage`)

| Method · path | Body | Returns | Errors |
|---|---|---|---|
| `GET /bank-template` | — | active template (password as `isSet: true`) + field list | — |
| `PUT /bank-template` | `{ name, sheetName, columns: [{ header, field }], totalRow, passwordMode, password?, bankEmail, ccEmails, fromMailbox, version }` | template | `VALIDATION_FAILED` (≥ 2 columns, `amount` and `bank.accountNumber` required, sheet name ≤ 31 chars), `CONFLICT` |
| `GET /bank-template/preview` | — | first 3 rows (masked) of the last approved run or demo rows | — |

## 2. Bank sheets

| Method · path | Permission | Body | Returns | Errors |
|---|---|---|---|---|
| `GET /bank-sheets` | `bank_sheet.view` | `year` | sheets with status, send date, totals | — |
| `GET /bank-sheets/:runId` | `bank_sheet.view` | — | sheet + timeline + rows (included/excluded) + allowed actions | — |
| `POST /bank-sheets/:id/hold` | `bank_sheet.hold` | `{ reason }` | sheet | `INVALID_STATE` |
| `POST /bank-sheets/:id/resume` | `bank_sheet.release` | — | sheet | `INVALID_STATE` |
| `POST /bank-sheets/:id/send-now` | `bank_sheet.release` | — + Idempotency-Key | sheet (sending) | `INVALID_STATE` (not SEND_NOW_REQUIRED) |
| `POST /bank-sheets/:id/retry` | HR, CEO | — | sheet | `INVALID_STATE` (not FAILED) |
| `POST /bank-sheets/:id/regenerate` | HR | `{ reason }` | sheet | `INVALID_STATE` (SENT) |
| `GET /bank-sheets/:id/file` | HR, CEO | — | encrypted `.xlsx` stream (audited) | — |
| `POST /bank-sheets/:id/password/reveal` | HR | `{ reason }` | `{ password }` (audited) | — |
| `POST /bank-sheet-rows/:rowId/paid-manually` | HR | `{ note }` | row | `INVALID_STATE` (included row) |

## 3. Pay slips

| Method · path | Permission | Body / query | Returns |
|---|---|---|---|
| `GET /payslips?runId=` | `payslip.view_all` | `status, q, page` | rows |
| `GET /payslips/:id/file` | `payslip.view_all` | — | PDF stream (audited) |
| `POST /payslips/:id/resend` | `payslip.view_all` (HR) | — | 202 |
| `POST /payslips/:id/regenerate` | HR | — | payslip (`INVALID_STATE` if SENT) |
| `POST /payslips/send-failed?runId=` | HR | — | 202 (resend all FAILED) |

## 4. Portal (`/api/v1/me/*`, session user linked to an employee)

| Method · path | Returns |
|---|---|
| `GET /me/profile` | code, name, designation, department, joining date, phone, bank (masked + bank name), ID card status |
| `GET /me/payslips` | list (month, title, net, sent date) |
| `GET /me/payslips/:id/file` | protected PDF (404 if not own) |
| `GET /me/notifications` · `POST /me/notifications/:id/read` | inbox (same as `/notifications/mine`) |

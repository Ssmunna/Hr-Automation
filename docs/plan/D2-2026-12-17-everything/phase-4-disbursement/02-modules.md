# D2 · P4 · 02 Modules: Disbursement & Pay Slips

Cards B-01 … B-05 ([00-scope](../00-scope.md)). Days: Wed 9 Dec (B-01), Sun 13 Dec. After the CEO approves, SAF builds the Janata Bank sheet, previews it to HR and the CEO, sends it on the 10th, emails pay slips 5 hours later, and shows them in the employee portal.

Design PNGs: *Bank template*, *Bank sheet scheduled*, *Bank sheet on hold*, *Bank sheet hold dialog*, *Bank sheet failed*, *Bank sheet send now*, *Bank sheet (CEO view)*, *Pay slips*, *Pay slip PDF (A4)*, *Portal*, *Portal my profile*, *Portal my pay slips*, *Portal inbox*.

## 1. Modules

| Module | Owns | Purpose |
|---|---|---|
| `bank-templates` | `bank_templates` | Column mapping in the bank's order, sheet settings, password, bank email (Q30) |
| `bank-sheets` | `bank_sheets`, `bank_sheet_rows` | Generate on approval, send-date calculation, preview, Hold/Resume, scheduled send, Send now, paid manually |
| `payslips` | `payslips` | PDF generation (Puppeteer + qpdf), scheduled email, resend, downloads |
| `portal` | — | Employee self-service: profile, pay slips, inbox (`/me`) |

## 2. Bank template (B-02)

**Screen** (*Bank template.png*, at `/app/bank/template`, `bank_template.manage`, HR):

| Panel | Content |
|---|---|
| Columns, in the bank's order | Rows "1. Beneficiary Name ← Employee name", "2. Account No ← Account number", "3. Branch ← Branch", "4. Amount (BDT) ← Amount, rounded to whole taka". Add / remove / move columns; header text is free; the source is chosen from a fixed field list |
| Sheet settings | Sheet name; file password mode (Fixed (default, Q30) · New each month); password (Fixed: set once, write-only); bank email address; CC; send from mailbox (official mailbox, Q34) |
| Preview with sample rows | The first three rows of the last approved run (or demo rows), account numbers masked |

**Field list** for columns: `employee.fullName`, `employee.code`, `bank.accountName`, `bank.accountNumber`, `bank.branchName`, `bank.routingNumber`, `amount`, `amountInWords`, `month.label`, `serialNo`, `constant:<text>`.

The real Janata Bank layout arrives Sat 12 Dec. The default template uses the four columns above and is replaced in the UI without code changes.

## 3. Bank sheet (B-02, B-03)

**Generation** (outbox handler for `payroll.approved`, job `documents:bank_sheet.xlsx`):
1. Create the `bank_sheets` row (one per run) with a snapshot of the template.
2. Create one row per payroll item:

   | Situation | Row |
   |---|---|
   | `pay_manually = false` and net > 0 | **included** |
   | no account | excluded `NO_ACCOUNT` |
   | account is not Janata | excluded `NOT_JANATA` |
   | net = 0 | excluded `ZERO_NET` |

   Amount = item net (already whole taka; P3 rounding).
3. Write the `.xlsx` with ExcelJS. Account numbers are decrypted in the worker only, in memory. Then encrypt the file with **xlsx-populate** (`workbook.toFileAsync(path, { password })`, the Excel agile encryption used by "Encrypt with Password"). Store it in MinIO as CONFIDENTIAL. The plain file never touches disk outside the worker's tmpfs.
4. Totals and counts; status GENERATED; compute `send_at` and `preview_at` (§4); schedule `bank_sheet.preview` and `bank_sheet.send`. If `send_at` has already passed, set SEND_NOW_REQUIRED instead (§5).
5. The run becomes DISBURSING.

**Screen** (*Bank sheet scheduled.png*, at `/app/bank/:runId`, `bank_sheet.view`: HR, CEO):
- Header: "Bank sheet: December 2026 · Monthly run · Scheduled"; actions **Hold**, **Download file**, **Send now** (enabled only when SEND_NOW_REQUIRED).
- Banner "Sends Sun 10 Jan 2027, 10:00 AM to disbursement@janatabank… · Moved to the previous working day if the 10th is a weekend or holiday."
- Timeline: Approved → Generated → Preview sent → Scheduled → Sent → Pay slips scheduled.
- Stat cards: Included (people), Total to the bank, Excluded (people).
- **Included employees** list (name, amount), total; **Excluded (no Janata account)** list with **Mark paid manually** ("She is paid outside the bank sheet. Her pay slip is still sent").

The design's "Net 89,999.60 → 90,000" column pair is not needed: net is already whole taka, so the list shows a single amount.

**Download file:** HR and the CEO only, audited. The response is the encrypted file; the password is shown only to HR, in a Reveal dialog (audited).

**Regenerate file** (HR, before SENT, reason): rebuilds the `.xlsx` from the same rows, for example after the template's column order changed. Rows and amounts don't change, because they come from the locked run.

## 4. Send date and preview

```js
// bank-sheets/schedule.js
export function computeSendAt(run, s /* settings */, cal /* { weekendDays, holidays } */) {
  const payMonth = addMonths(run.month, 1);                       // December run → January
  const day = run.type === 'MONTHLY' ? setDate(payMonth, s.bank.send_day) : run.params.payDate;   // off-cycle: chosen date (P5)
  const sendDay = previousWorkingDay(day, cal);
  return atDhaka(sendDay, s.bank.send_time);                       // 10:00 Asia/Dhaka
}
export function computePreviewAt(sendAt, s, cal) {
  const d = previousWorkingDay(addDays(toDhakaDate(sendAt), -s.bank.preview_days_before), cal); // 2 days, moved off weekends/holidays
  return atDhaka(d, s.bank.preview_time);                          // 09:00
}
```

Examples (weekend Fri + Sat, the default):

| Payroll | 10th | Holidays | Send | Preview |
|---|---|---|---|---|
| December 2026 | Sun 10 Jan 2027 | — | **Sun 10 Jan, 10:00** | Fri 8 Jan → **Thu 7 Jan, 09:00** |
| March 2027 | Sat 10 Apr 2027 | — | **Thu 8 Apr, 10:00** (B-03 "done when") | **Tue 6 Apr, 09:00** |
| August 2027 | Fri 10 Sep 2027 | — | **Thu 9 Sep, 10:00** | **Tue 7 Sep, 09:00** |
| February 2027 | Wed 10 Mar 2027 | 9–11 Mar (example Eid) | **Mon 8 Mar, 10:00** | Sat 6 Mar → **Thu 4 Mar, 09:00** |

If approval happens after `preview_at` but before `send_at`, the preview is sent immediately and the send stays as scheduled.

## 5. Hold, resume, send now, failure

| Action | Who | Allowed in | Effect |
|---|---|---|---|
| **Hold** (*Bank sheet hold dialog.png*) | `bank_sheet.hold` (HR, CEO) | GENERATED, PREVIEW_SENT, SCHEDULED, SEND_NOW_REQUIRED | ON_HOLD with reason; the preview and send actions are held. *Bank sheet on hold.png* banner: "On hold by Safwana Rahman: account numbers being checked" |
| **Resume** | `bank_sheet.release` (CEO or delegate) | ON_HOLD | back to SCHEDULED (or PREVIEW_SENT if the preview went out); if `send_at` has passed → SEND_NOW_REQUIRED |
| **Send now** (*Bank sheet send now.png*) | `bank_sheet.release` (CEO or delegate) | SEND_NOW_REQUIRED | confirm dialog "Send the December 2026 bank sheet (41 people, BDT 3,107,600) to disbursement@… now?"; sends immediately; `sent_by_id` |
| **Retry** (*Bank sheet failed.png*) | HR, CEO | FAILED | resends the same file. The failure reason and the provider error are shown |
| **Mark paid manually** | HR | any; rows excluded | `paid_manually_at` + note (e.g. "Cash on 11 Jan"). Allowed after SENT too (trigger permits only this) |

SEND_NOW_REQUIRED opens reminder `bank_sheet.send_now` for the CEO (daily) and sends `bank_sheet.send_now_required`.

**Send** (scheduled action `bank_sheet.send`, or Send now):
1. Lock the sheet row (`FOR UPDATE`); exit if `sent_at` is set (no double send, [D1/P1/09 §5](../../D1-2026-12-09-hiring/phase-1-foundation/09-queues-scheduler.md)).
2. Emit `bank_sheet.sent` to the BANK audience: email from the official mailbox to the template's bank email (+ CC) with the encrypted `.xlsx` attached. The body comes from template `bank_sheet.sent` (month, count, total, contact). The password is **never** in the email.
3. On provider acceptance: SENT, `sent_at`, `notification_id`; HR + CEO in-app; schedule `payslips.send` at `sent_at + 300 min` (`pickRunAt` fixed delay; quiet hours → 09:00).
4. After 5 failed attempts: FAILED with the reason; `bank_sheet.failed` to HR, CEO and Admin.

Staging always redirects the bank email to `MAIL_REDIRECT_TO` (enforced in the email adapter by environment).

## 6. Pay slips (B-04)

**Generation** (job `documents:payslip.pdf`, one per item, started when the bank sheet is generated):
- HTML from the pay slip template (`templates/payslip.hbs`, the layout of *Pay slip PDF (A4).png*):
  - company header with address, "Pay slip · December 2026";
  - employee box: code, name, designation, month, department, "Paid on" = bank send date;
  - **Earnings** and **Deductions** tables built from the active lines, with totals;
  - employer PF note: "Employer PF 2,000 is paid by the company. It is not deducted from your salary.";
  - Attendance box from the item snapshot; KPI box;
  - **Net payable** with the amount in words ("Taka Forty Four Thousand Eight Hundred Thirty Three only");
  - footer "Computer-generated, no signature required." and the password hint.
- Render with Puppeteer (`page.pdf({ format: 'A4', printBackground: true })`), a single shared browser in the worker, concurrency 2.
- Protect with **qpdf**: `qpdf --encrypt <user> <owner> 256 --print=full --modify=none -- in.pdf out.pdf`.
  - The user password is `<employee code>-<birth year>`, e.g. `SS-0114-1995` (Q31; the design footer's example is updated to this format).
  - The owner password is random per file and not stored.
  - No password if `settings.payslip.password_enabled = false` or `employee.payslip_password_off`.
- Missing birth date while passwords are on: the slip is generated **without** a file, status FAILED ("Birth date missing; add it on the profile, then Regenerate"), and HR is notified.
- Fonts: Inter + Noto Sans Bengali installed on the server, so Bangla names render.

**Sending** (scheduled action `payslips.send`, 5 h after the bank email):
- one email per employee (event `payslip.sent`, EMPLOYEE → E) with the PDF attached;
- statuses SCHEDULED → SENT / FAILED;
- excluded (manually paid) employees get theirs too;
- when all are SENT or FAILED, the run → COMPLETED and HR gets a summary.

**Pay slips screen** (*Pay slips.png*, at `/app/payslips`, `payslip.view_all`): run selector; rows with employee, net, status, sent time ("5 h after the bank email"), **Preview** (PDF in the browser for HR), **Resend**, **Regenerate** (only before sending, or for FAILED). Filter: Failed.

## 7. Employee portal (B-05)

Mobile-first layout with a teal top bar and bottom tabs (`PortalLayout`, [design §4](../../design/00-design-implementation.md)), at `/me`, role EMPLOYEE (any user linked to an employee):

| Tab | Content | PNG |
|---|---|---|
| My profile | Code, name, designation, department, joined, phone, bank "•••• 8901, Janata Bank", ID card status card ("Ready. Collect it from HR."), "To change your details, ask HR." | *Portal my profile.png* |
| My pay slips | List by month (latest first): month, net, Download (the same protected PDF) | *Portal my pay slips.png* |
| Inbox | The user's in-app notifications (pay slip sent, ID card ready, …) | *Portal inbox.png* |

Employees see only their own data. Every portal endpoint takes the employee id from the session, never from the URL. Staff users who are also employees get a "My pay slips" link in the user menu that opens `/me`.

## 8. Settings added

| Key | Default |
|---|---|
| `bank.send_day` / `bank.send_time` | 10 / 10:00 |
| `bank.preview_days_before` / `bank.preview_time` | 2 / 09:00 |
| `payslip.delay_minutes` | 300 |
| `payslip.password_enabled` | true |
| `company.address`, `company.name` | used in pay slip and bank email |

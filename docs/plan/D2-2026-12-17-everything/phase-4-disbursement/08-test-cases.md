# D2 · P4 · 08 Test Cases: Disbursement & Pay Slips

## Send date (B-03), unit

| ID | Case | Expected |
|---|---|---|
| SD-01 | December 2026 run, no holidays | send Sun 10 Jan 2027 10:00; preview Thu 7 Jan 09:00 |
| SD-02 | March 2027 run (10 Apr = Saturday) | send **Thu 8 Apr 10:00**; preview Tue 6 Apr 09:00 |
| SD-03 | August 2027 run (10 Sep = Friday) | send Thu 9 Sep 10:00 |
| SD-04 | February 2027 run with holidays 9–11 Mar | send Mon 8 Mar 10:00; preview Thu 4 Mar 09:00 |
| SD-05 | Weekend changed in settings to Sat only | 10 Sep 2027 (Fri) stays the send day |

## Bank sheet (B-02, B-03)

| ID | Type | Case | Expected |
|---|---|---|---|
| BS-01 | I | Approve a run with 42 items (1 no account, 1 non-Janata, 40 normal) | Sheet GENERATED; 40 included, 2 excluded with reasons; total = Σ included nets (B-02 "done when"); run DISBURSING |
| BS-02 | I | Open the generated `.xlsx` with the template password / without | Opens (ExcelJS read after xlsx-populate decrypt in test) / fails |
| BS-03 | I | `.xlsx` content | Columns in template order; account numbers full inside the file; total row; amounts are integers |
| BS-04 | I | Search DB and logs for an account number after generation | Found only as ciphertext |
| BS-05 | I | Preview time reached (fake clock) | HR + CEO email with the attachment; no password in the body; status SCHEDULED |
| BS-06 | I | Hold before send, time passes send_at | Not sent; status ON_HOLD; resume → SEND_NOW_REQUIRED (B-03 "held sheet never sends") |
| BS-07 | I | HR tries Resume | 403 (CEO only, or delegate) |
| BS-08 | I | Approve on 11 Jan for December | SEND_NOW_REQUIRED; CEO reminder; scheduled send not created |
| BS-09 | I | CEO Send now twice quickly | One bank email (row lock + dedupe key) |
| BS-10 | I | Gmail 500 ×5 | FAILED with reason; alerts; Retry → SENT |
| BS-11 | I | Staging environment | Bank email delivered to `MAIL_REDIRECT_TO` only |
| BS-12 | I | Mark paid manually on an included row / excluded row after SENT | `INVALID_STATE` / OK |
| BS-13 | I | Change a row amount after SENT via SQL | Trigger error |
| BS-14 | I | Regenerate file after changing column order (before send) | New file, same rows; audit with reason |
| BS-15 | I | Scheduled actions screen: Run now on `bank_sheet.send` while SCHEDULED | Refused (use Send now flow) |
| BS-16 | E | Bank sheet screens | Match *Bank sheet scheduled / on hold / hold dialog / failed / send now.png* |

## Pay slips and portal (B-04, B-05)

| ID | Type | Case | Expected |
|---|---|---|---|
| PS-01 | I | Generate a slip for SS-0114 born 1995 | PDF opens with `SS-0114-1995` only (qpdf `--check --password=`) (B-04 "done when") |
| PS-02 | I | PDF text | Earnings/deductions equal active lines; net in words correct; employer PF note when PF applies |
| PS-03 | U | Amount in words: 44,833 / 100,000 / 1,05,000 / 0 | "Forty Four Thousand Eight Hundred Thirty Three" / "One Lakh" / "One Lakh Five Thousand" / "Zero" (lakh-crore system) |
| PS-04 | I | Employee without birth date | Slip FAILED "Birth date missing"; HR notified; after adding the date, Regenerate → GENERATED |
| PS-05 | I | Bank email SENT at 15:00 (fake clock) | `payslips.send` at 20:00; emails sent with the PDF; run COMPLETED |
| PS-06 | I | Bank email SENT at 17:00 | Pay slips at 22:00 → quiet → next day 09:00 |
| PS-07 | I | Password turned off for one employee | Unprotected PDF for that employee only |
| PS-08 | I | Employee A requests B's slip file | 404 |
| PS-09 | I | Excluded (manual pay) employee | Still gets the slip |
| PS-10 | I | Bangla name "তানভীর আহমেদ" | Renders in the PDF (Noto Sans Bengali) |
| PS-11 | E | Portal on 360 px | Matches *Portal my profile / my pay slips / inbox.png*; download works |

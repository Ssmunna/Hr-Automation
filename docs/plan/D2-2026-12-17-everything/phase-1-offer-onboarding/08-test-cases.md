# D2 · P1 · 08 Test Cases: Offer & Onboarding

## Offer (O-02, O-03)

| ID | Type | Case | Expected |
|---|---|---|---|
| OF-01 | U | Totals for the design example (Fixed 50,000 · Variable 10,000 · House 20,000 · Attendance 3,000 · Mobile 1,500 · DPS 2,000) | Earnings 84,500.00 · Deductions 2,000.00 · Total 82,500.00 |
| OF-02 | I | Client sends a wrong total | Server ignores it and stores recomputed totals (CHECK holds) |
| OF-03 | I | Submit at 14:00 Dhaka | `offer.send` run_at = next day 09:00 (00:00 is quiet) |
| OF-04 | I | Submit at 08:00 Dhaka | run_at = 18:00 the same day |
| OF-05 | I | Second offer while one is SCHEDULED | 409 (`ux_offers_live`) |
| OF-06 | I | CEO edits a SCHEDULED offer | Saved; send time unchanged; the email at send time shows the new amounts |
| OF-07 | I | HR holds, time passes run_at, HR resumes | Nothing sent while held; on resume it sends now (or 09:00 if quiet) |
| OF-08 | I | Cancel a SCHEDULED offer | CANCELLED + reason; action cancelled; a new offer is allowed |
| OF-09 | I | `offer.send` runs | SENT; deadline = +3 days; token; email with all components and the deadline in Dhaka time |
| OF-10 | I | Accept via link | ACCEPTED; enrollment WAITING; `enrollment.invited` email; HR + CEO notified |
| OF-11 | I | Accept twice / accept after decline | `INVALID_STATE` |
| OF-12 | I | Decline with reason | DECLINED; HR + CEO email + in-app with reason |
| OF-13 | I | Deadline passes (fake clock) | EXPIRED by the hourly job; link → *Offer expired*; HR + CEO notified |
| OF-14 | I | HR extends an expired offer | SENT again; new token; candidate email |
| OF-15 | I | Daily reminders over 3 days | One per day at 10:00; none on the send day; none after the answer |
| OF-16 | I | Record an offer already accepted (bridge, sent on 12 Dec) | Offer ACCEPTED with `recorded_manually`; enrollment invite sent |
| OF-17 | I | HR tries to create an offer | 403 (`offer.create` is CEO/delegate) |
| OF-18 | I | Supervisor lists offers | 403 (no `offer.view`) |
| OF-19 | E | CEO fills the form at 1440 × 900 | Matches *Offer form (CEO).png*: live total card |

## Enrollment and employee (O-04, O-06)

| ID | Type | Case | Expected |
|---|---|---|---|
| EN-01 | I | Open the enrollment link | Prefilled name, father's name, phone, address from the application |
| EN-02 | I | Submit with bank number `1234567890123` | `account_number_enc` set, `last4 = 0123`, hash set; the number appears in no log or answers JSON |
| EN-03 | I | Submit without a date of birth | 400 |
| EN-04 | I | "No Janata account" checked | No bank row; employee later flagged "No bank account" in payroll |
| EN-05 | I | HR returns with a reason, candidate resubmits | RETURNED → SUBMITTED; link extended 7 days |
| EN-06 | I | HR approves | Employee `SS-0001` PRE_JOINING; structure from the joining date with the offer lines; bank account; ID card PENDING; Marketing reminder |
| EN-07 | I | Two approvals in parallel (different enrollments) | Distinct codes from the sequence |
| EN-08 | I | Approve twice (same Idempotency-Key / new key) | Same response / `INVALID_STATE` |
| EN-09 | I | Activation job on the joining date | ACTIVE; EMPLOYEE user + invite email; not run before the date |
| EN-10 | I | The employee's email belongs to an existing staff user | Linked to that user; EMPLOYEE role added; no duplicate user |
| EN-11 | I | Revise salary from 1 Feb 2027 | Old structure ends 31 Jan; new one starts 1 Feb; audit; overlapping insert attempt → DB error |
| EN-12 | I | Revise salary dated inside an approved payroll month | `INVALID_STATE` (use arrears) |
| EN-13 | I | Supervisor opens the employee salary tab | 403 |
| EN-14 | I | EZ HR export | CSV with the configured columns; rows marked exported; second "not exported" export is empty |
| EN-15 | E | Mobile enrollment 3 steps | Matches *Enrollment form.png* → review → done |

## Letter (O-05)

| ID | Type | Case | Expected |
|---|---|---|---|
| LT-01 | I | Engineering + `backend-engineer` variant exists | That variant used; preview names it |
| LT-02 | I | No variant for Marketing | Default template used |
| LT-03 | I | HR one-off edit then send | `edited_by_hr`; stored HTML sent; audit |
| LT-04 | I | Update the letter after sending | DB trigger error; API `INVALID_STATE` |
| LT-05 | I | Resend | Same stored letter, new notification `resend:1` |

## ID cards (O-07)

| ID | Type | Case | Expected |
|---|---|---|---|
| IC-01 | I | Marketing lists ID cards | Only ID-card fields in the JSON (no salary, bank, NID, email) |
| IC-02 | I | Export 3 | ZIP with `cards.csv` + `<code>.jpg` ×3; rows EXPORTED |
| IC-03 | I | Mark done | DONE; `idcard.ready` emails; reminder closes when none left |
| IC-04 | I | Marketing opens `/employees/:id` | 403 |
| IC-05 | I | Reprint while a request is open | 409 (`ux_id_cards_open`) |

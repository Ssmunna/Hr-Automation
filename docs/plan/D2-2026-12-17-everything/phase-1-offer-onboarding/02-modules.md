# D2 · P1 · 02 Modules: Offer & Onboarding

Cards O-01 … O-07 ([00-scope](../00-scope.md)). Day: Wed 9 Dec (pm) – Thu 10 Dec. Covers the CEO's offer for a selected candidate, the offer email 10 h later, Accept/Decline, enrollment, the appointment letter, the employee record with its salary structure, the login on the joining date, and the ID card.

Design PNGs: *Offers list (all 8 statuses)*, *Offer form (CEO)*, *Offer form submit dialog*, *Offer detail*, *Candidate offer page*, *Offer expired*, *Enrollment form*, *Enrollment review step*, *Enrollment done*, *Enrollment review (HR)*, *Appointment letter*, *Employees directory*, *Employee profile salary structure*, *ID cards (Marketing)*. Status labels: [design §6](../../design/00-design-implementation.md).

## 1. Modules

| Module | Owns | Purpose |
|---|---|---|
| `salary-components` | `salary_components` | Component list (earning/deduction, payroll role); seeded core, admin can add "other" components |
| `offers` | `offers`, `offer_lines` | Offer form, totals, scheduled send, hold/cancel, response page, reminders, expiry, "record an offer already sent" |
| `enrollments` | `enrollments` | Enrollment form (prefilled), HR review/return/approve (lock), EZ HR CSV |
| `employees` | `employees`, `employee_bank_accounts`, `salary_structures`, `salary_structure_lines` | Employee creation, code, directory, profile tabs, structure revisions, activation and login on the joining date |
| `letters` | `appointment_letters` | Appointment letter from the department/role template, one-off HR edit, send, print view |
| `id-cards` | `id_card_requests` | Marketing queue, CSV + photo ZIP export, bulk done, "ID card ready" email |

## 2. Salary components

These are seeded as system components; names are editable, codes and roles are fixed:

| Code | Name | Kind | Role | Offer form label |
|---|---|---|---|---|
| `FIXED` | Fixed salary | Earning | FIXED | Fixed salary |
| `VARIABLE` | Variable salary | Earning | VARIABLE_KPI | Variable salary, "Paid by KPI %" |
| `HOUSE_RENT` | House rent | Earning | HOUSE_RENT | House rent |
| `ATTENDANCE_ALLOWANCE` | Attendance allowance | Earning | ATTENDANCE_ALLOWANCE | Attendance allowance |
| `DPS` | DPS | Deduction | DPS | DPS, "Taken from salary each month" |

Admins can add components with role OTHER_EARNING or OTHER_DEDUCTION, for example "Mobile allowance". On the offer form they appear under **Add component** with the sub-line "Other component". A component that is used in any structure can't be deleted, only made inactive.

## 3. Offer (O-02)

**Who:** the CEO or a delegate holding `offer.create`. HR can view (`offer.view`). HR and the CEO can hold or cancel (`offer.cancel`).

**Entry points:** "Create offer" on a SELECTED application, on the CEO's final-decision screen after Select, and from the reminder `offer.create` (opened on Select; it appears in the CEO's My Tasks as "Fill the offer for Tanvir Ahmed").

**Form** (*Offer form (CEO).png*, at `/app/offers/new?application=`):

| Section | Fields |
|---|---|
| The job | Employment type (Probationary / Contractual / Internship), Hours (Full-time / Part-time), Designation (prefilled from the circular), Joining date, Training Yes/No + from/to dates |
| Salary, per month in BDT | One row per active component with an Earning/Deduction badge and an amount input; **Overtime** Yes/No + Max hours (and level, if salary rules define levels); **Add component** |
| Added by admin | Fields from the published `offer` form (e.g. "Probation length in months"). Admin edits them in the form editor |
| Total card (sticky, right) | **Total monthly salary = earnings − deductions**; earnings and deductions lines; earnings vs deductions bar; note "Variable salary is the most he can earn. What he actually gets depends on his KPI. Overtime is paid on top." |

Rules:
1. Totals are computed in the browser for display and **recomputed on the server** with decimal arithmetic (`lib/money.js`) before saving. The CHECK `total_monthly = earnings_total − deductions_total` guards the stored values.
2. **Save draft** keeps the offer in DRAFT.
3. **Submit offer** opens a confirm dialog (*Offer form submit dialog.png*): "The offer email goes to Tanvir Ahmed at 9:00 AM tomorrow (10 hours from now, moved out of night hours). You can still edit or hold it until then." Confirming:
   - status → SCHEDULED;
   - schedules `offer.send` with `run_at = pickRunAt(now, offer.send_delay_minutes, same)`. The default is 600 minutes, a fixed delay moved to 09:00 when it lands in quiet hours, so 14:00 → 00:00 → **09:00 next day**;
   - closes the `offer.create` reminder.
4. **Edit until sent:** while the offer is SCHEDULED or ON_HOLD, the CEO can edit it. The send time stays the same; the email uses the values at send time.
5. **Hold / Resume / Cancel** (HR or CEO, reason required for hold and cancel). The offer status mirrors the action: ON_HOLD ⇄ SCHEDULED, CANCELLED. A cancelled offer frees the application for a new offer (partial unique `ux_offers_live`).
6. **Record an offer already sent** (HR or CEO): the D1 → D2 bridge for candidates selected 9–16 Dec. It uses the same form plus "Sent on" (date) and "Candidate's answer" (No answer yet / Accepted / Declined).
   - The offer is created with `recorded_manually = true`, status SENT/ACCEPTED/DECLINED, `sent_at` = the given date and `response_deadline` = sent + 3 days (or now + 3 days if that has passed and there is no answer yet).
   - **Accepted** starts enrollment immediately.
   - **No answer yet** sends the candidate the response link with a short note: "Here is your offer from Second Source in writing."
   - The D1 "offer bridge" banner on SELECTED applications is removed in D2.

**Offers list** (*Offers list (all 8 statuses).png*, at `/app/offers`):
- Chips: All · Draft · Scheduled · On hold · Sent · Accepted · Declined · Expired · Cancelled.
- Search by candidate or position.
- Columns: candidate, position, type, joining date, monthly salary (= total), status with sub-line ("sends 10 Dec, 9:00 AM", "on 8 Dec, 9:00 AM", "held by Safwana Rahman", "no reply by 1 Dec", "by CEO"), response by.
- Salary columns are visible only to users with `offer.view` (HR, CEO).

**Offer detail** (*Offer detail.png*):
- Status timeline: Created → Scheduled → Sent → Accepted.
- The scheduled-send chip with Hold/Cancel.
- A response deadline countdown and the reminders sent.
- Salary breakdown, and the enrollment and letter status once those exist.

## 4. Offer response (O-03)

- **Email** (`offer.sent`): greeting, position, joining date, total monthly salary with a component table (same order as the form), training dates if any, overtime note, the deadline ("Please reply by Sun 13 Dec 2026, 9:00 AM") and two buttons **Accept offer** / **Decline**. Both go to the response page; nothing changes on a single click from email scanners.
- **Candidate offer page** (`/offer/:token`, *Candidate offer page.png*, mobile-first): offer summary, then **Accept** (checkbox "I accept this offer and the joining date") or **Decline** (optional reason). The token is `OFFER_RESPONSE`, unlimited views, valid until `response_deadline`.

| Answer | Effects |
|---|---|
| Accept | offer ACCEPTED, `responded_at`; enrollment created (WAITING) + `ENROLLMENT` token (14 days) + `enrollment.invited` email; HR + CEO `offer.accepted` |
| Decline | offer DECLINED + reason; HR + CEO `offer.declined` (in-app + email); the application stays SELECTED so the CEO can make a new offer or close it |
| No answer | daily `offer.response_reminder` at 10:00 Dhaka (not on the send day); at `response_deadline` the hourly job sets EXPIRED → HR + CEO `offer.expired`; the link then shows *Offer expired.png* |

- **Deadline:** `response_deadline = sent_at + offer.response_days` (3 days) and is shown in Dhaka time. HR can **extend** it (new deadline + reason). That re-activates an EXPIRED offer to SENT, if no new offer exists.

## 5. Enrollment (O-04)

**Form:** the published `enrollment` form. It is opened from `/enroll/:token`, 3 steps (*Enrollment form.png* → *Enrollment review step.png* → *Enrollment done.png*), and **prefilled** from the application.

| Section | System fields (→ column) | Notes |
|---|---|---|
| Personal information | full name, father's name, phone, address (→ `employees.*`), **date of birth** (→ `birth_date`) | Prefilled except date of birth. **Date of birth is added to the design's form** because the pay-slip password uses the birth year (Q31) |
| Your photo | photo (IMAGE, square crop preview, JPG/PNG ≤ 5 MB) → `photo_file_id` | Shown on the ID card |
| Blood group | SELECT A+ … O- → `blood_group` | |
| Janata Bank account | account name, account number (sensitive, digits only, 10–17, helper "About 13 digits"), branch; "I don't have a Janata Bank account" checkbox | Encrypted on submit (`account_number_enc`, `_hash`, `last4`); "Stored securely. Only HR payroll can see it." No account → employee flagged "No bank account" in payroll (Q29) |
| Emergency contact | name, relation, phone | |
| A few more things | admin-added fields (e.g. T-shirt size) | |

NID is not asked again; it is copied from the candidate record (already encrypted).

**HR review** (`/app/enrollments/:id`, *Enrollment review (HR).png*; `enrollment.view`):
- Read-only submission. The bank number is masked "•••• 4821" with Reveal (HR only, audited). The photo is shown.
- **Return** (reason) sends the candidate a link to fix the form (WAITING → RETURNED → the candidate resubmits → SUBMITTED).
- **Approve** locks the enrollment and creates the employee (§6).
- **EZ HR CSV** (`enrollment.export`): exports approved enrollments, either the not-yet-exported ones or a date range. Columns: employee code, full name, father's name, date of birth, gender (if a form field exists), phone, email, department, designation, joining date, blood group, address, emergency contact. Sets `ezhr_exported_at`. The column order is a setting (`ezhr.csv_columns`) **[confirm with an EZ HR import sample]**.

## 6. Employee and salary structure (O-06)

**On enrollment approval** (one transaction):
1. Employee created with `code = 'SS-' || lpad(nextval('employee_code_seq'), 4, '0')`, status PRE_JOINING. Personal fields come from the enrollment, job fields from the offer, NID from the candidate.
2. Bank account (if given) is created with `is_janata = true`.
3. **Salary structure** from the offer lines: `effective_from = joining_date`, `effective_to = null`, source OFFER, overtime settings from the offer.
4. **Probation end** = joining date + the "probation months" offer field (if present).
5. ID card request PENDING → event `idcard.requested` (Marketing reminder).
6. Audit; outbox `employee.created` (HR in-app).

**Activation job** `employees.activate` (00:10 Dhaka, daily): PRE_JOINING with `joining_date ≤ today` → ACTIVE. It creates the login user (email = employee email, role EMPLOYEE), creates a `STAFF_INVITE` token and sends `employee.account_created` ("Set your password to see your pay slips").

**Payroll inclusion** (used by D2 P3): an employee is in a month's run when their structure periods overlap the month and status is ACTIVE or SEPARATED within the month. PRE_JOINING employees are never in a run. The first month is prorated from the joining date.

**Employees directory** (*Employees directory.png*, `employee.view`; supervisors D, no salary): photo, code, name, department, designation, type, joining date, status. Filters: department, status, type. Search.

**Employee profile** tabs:

| Tab | Content | Who |
|---|---|---|
| Profile | Personal fields, emergency contact, NID masked | `employee.view` (sensitive parts HR only) |
| Job | Department, designation, contract type, hours, joining date, probation end | `employee.view` |
| Salary structure | Effective-dated table (*Employee profile salary structure.png*): effective from, one column per component, total, changed by; **Revise salary** (HR, `employee.manage` + `payroll.view`) = new structure with effective date + reason; the previous one gets `effective_to = new_from − 1` | HR, CEO only |
| Bank | Masked active account, history; **Change account** (HR, reason) deactivates the old account and creates the new one | HR, CEO |
| Documents | Appointment letter (print view), CV, enrollment photo | HR |
| Pay slips | D2 P4 | HR, CEO, the employee |
| History | Audit timeline | HR |

**Edit** (HR): job and personal fields with a reason. A department or designation change takes effect immediately and is audited. Salary changes only go through Revise salary.

## 7. Appointment letter (O-05)

- **Template:** event `letter.appointment`, channel EMAIL, with department/designation variants. The most specific one wins, e.g. Engineering + `backend-engineer` → Engineering → default ([P1/08 §5](../../D1-2026-12-09-hiring/phase-1-foundation/08-notifications-templates.md)).
- **Merge fields:**
  - candidate: full name, father's name, address;
  - offer: designation, department, contract type, hours, joining date, training dates, probation months, salary component table (name + amount), total, overtime note;
  - employee: code;
  - company: name, address, signatory name and title (settings `company.signatory_*`);
  - today.
- **Screen** (*Appointment letter.png*, at `/app/employees/:id/letter`, `letter.send`):
  - rendered preview with the chosen template named ("Using: Appointment letter · Engineering · Backend engineer v2");
  - **Edit this letter** (a one-off Tiptap edit, audited; `edited_by_hr = true`);
  - **Print** (print CSS, A4) and **Send**.
- **Send:** the letter is stored as `appointment_letters` (frozen once sent) and emailed by `letter.sent` to the employee's email. There is no PDF (Q22); the print view lets HR print it for signature.

## 8. ID cards (O-07)

**Queue** (*ID cards (Marketing).png*, at `/app/id-cards`, `idcard.manage`):
- Columns: photo thumbnail, name, code, designation, department, blood group, joining date, emergency phone, status (Pending · Exported · Done).
- Marketing's API responses contain only these fields (projection in the service, not just hidden in the UI).
- Bulk select.
- **Export CSV + photos (ZIP)**: queued `documents:idcard.zip` with `cards.csv` and photos named `<code>.jpg`. The rows become EXPORTED and Marketing gets an in-app download link.
- **Mark as done** (bulk): DONE; `idcard.ready` email to the employee ("Your ID card is ready. Collect it from HR"). The portal profile shows "Ready".

HR can request a **reprint** from the employee profile (new request, reason REPRINT).

## 9. Settings added

| Key | Default |
|---|---|
| `offer.send_delay_minutes` | 600 |
| `offer.response_days` | 3 |
| `enrollment.link_days` | 14 |
| `ezhr.csv_columns` | list in §5 |
| `company.signatory_name`, `company.signatory_title` | HR provides |
| `employee.code_prefix` | `SS-` (4-digit sequence) |

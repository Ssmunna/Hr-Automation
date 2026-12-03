# D2 · P1 · 05 Notifications, Reminders, Jobs

## 1. Events

| Event | Audience → channels | Trigger | Variables (besides globals) |
|---|---|---|---|
| `offer.form_requested` | CEO (+ delegate) → A, T | CEO Select (replaces the D1 bridge banner) | `candidate.fullName`, `circular.title`, `actionUrl` |
| `offer.sent` | CANDIDATE → E, W | `offer.send` action | `candidate.firstName`, `offer.designation`, `department.name`, `offer.contractType`, `offer.workHours`, `offer.joiningDate`, `offer.lines[] {name, amount, kind}`, `offer.totalMonthly`, `offer.training {from,to}?`, `offer.overtime {eligible, maxHours}`, `offer.extra` (admin fields), `response.url`, `response.deadline` |
| `offer.response_reminder` | CANDIDATE → E, W | daily 10:00 while SENT | `candidate.firstName`, `offer.designation`, `response.url`, `response.deadline` |
| `offer.deadline_extended` | CANDIDATE → E | HR extends | as reminder |
| `offer.withdrawn` | CANDIDATE → E | cancelled after SENT | `candidate.firstName`, `offer.designation` |
| `offer.accepted` / `offer.declined` / `offer.expired` | HR, CEO → E, A | response / expiry | `candidate.fullName`, `offer.designation`, `declineReason?`, `actionUrl` |
| `enrollment.invited` | CANDIDATE → E, W | offer accepted | `candidate.firstName`, `enroll.url`, `enroll.expiresAt` |
| `enrollment.reminder` | CANDIDATE → E | daily while WAITING/RETURNED (≤ 5) | same |
| `enrollment.returned` | CANDIDATE → E | HR return | `candidate.firstName`, `returnedReason`, `enroll.url` |
| `enrollment.submitted` | HR → E, A | submit | `candidate.fullName`, `offer.designation`, `actionUrl` |
| `employee.created` | HR → A | approval | `employee.code`, `employee.fullName`, `joiningDate`, `actionUrl` |
| `letter.sent` | EMPLOYEE → E | HR send | the rendered letter (subject/body from `appointment_letters`) |
| `idcard.requested` | MARKETING → E, A, T | approval / reprint | `count`, `actionUrl` |
| `idcard.ready` | EMPLOYEE → E | mark done | `employee.firstName` |
| `employee.account_created` | EMPLOYEE → E | activation | `employee.firstName`, `employee.code`, `setPassword.url`, `portal.url` |

**Wording:** `offer.sent` is the first candidate message that may say "congratulations" or "selected" (Q19); the pre-selection forbidden-word rule does not apply to it. WhatsApp templates (off until approved): `saf_offer_sent` [firstName, designation, responseUrl, deadline], `saf_enrollment_invited` [firstName, enrollUrl].

## 2. Reminders

| Kind | Opened | Recipients | Closed |
|---|---|---|---|
| `offer.create` | CEO Select | CEO + delegate (`offer.create`) | offer submitted or recorded |
| `enrollment.review` | enrollment SUBMITTED | HR users | approve / return |
| `idcard.make` | first PENDING request | Marketing users | no PENDING/EXPORTED requests left |
| `letter.send` | enrollment approved | HR users | letter sent |

## 3. Scheduled actions and jobs

| Name | Kind | When | Idempotency / guard |
|---|---|---|---|
| `offer.send` | scheduled action (holdable) | submit + 600 min, quiet hours → 09:00 | key `offer.send:<offerId>`; processor exits unless the offer is SCHEDULED |
| `offers.expire` | cron hourly :20 | — | conditional UPDATE `status='SENT' AND response_deadline < now()` |
| `offers.response_reminders` | cron 10:00 daily | — | dedupe key `offer.response_reminder:<offerId>:<dhakaDate>`; skips the send day |
| `enrollments.reminders` | cron 10:00 daily | — | dedupe per day; stops after 5 |
| `employees.activate` | cron 00:10 daily | — | conditional UPDATE `status='PRE_JOINING'` |
| `idcard.zip` | documents queue | on export | jobId = export id |
| `ezhr.csv` | documents queue | on export | jobId = export id |

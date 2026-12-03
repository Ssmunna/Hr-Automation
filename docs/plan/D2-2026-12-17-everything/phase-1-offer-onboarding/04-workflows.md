# D2 · P1 · 04 Workflows: Offer, Enrollment, Employee

The application stays **SELECTED** throughout. The offer, enrollment and employee carry their own states, so the D1 application machine needs no change.

## 1. Offer

```mermaid
stateDiagram-v2
  [*] --> DRAFT: CEO opens the offer form
  DRAFT --> SCHEDULED: submit (offer.send at +10 h, moved out of quiet hours)
  SCHEDULED --> ON_HOLD: hold (HR/CEO, reason)
  ON_HOLD --> SCHEDULED: resume
  SCHEDULED --> SENT: offer.send runs → email + response token
  SENT --> ACCEPTED: candidate accepts
  SENT --> DECLINED: candidate declines
  SENT --> EXPIRED: deadline passes (hourly job)
  EXPIRED --> SENT: HR extends deadline (reason)
  DRAFT --> CANCELLED: cancel (reason)
  SCHEDULED --> CANCELLED: cancel (reason)
  ON_HOLD --> CANCELLED: cancel (reason)
  SENT --> CANCELLED: CEO withdraws (reason; candidate told)
  [*] --> SENT: record an offer already sent (bridge)
  [*] --> ACCEPTED: record an offer already accepted (bridge)
```

| Transition | Actor | Side effects (same transaction) |
|---|---|---|
| submit | `offer.create` (CEO / delegate) | totals recomputed; `scheduled_actions` `offer.send` (key `offer.send:<offerId>`); close reminder `offer.create`; audit |
| hold / resume / cancel | `offer.cancel` (HR, CEO) | scheduler hold/resume/cancel on `send_action_id`; offer status mirrored; cancelled after SENT → token revoked + `offer.withdrawn` email to the candidate |
| send (processor) | SYSTEM | re-read: SCHEDULED? then SENT, `sent_at`, `response_deadline = sent_at + offer.response_days`, `OFFER_RESPONSE` token (expires at the deadline), outbox `offer.sent` |
| accept | candidate (token) | ACCEPTED, `responded_at`; enrollment WAITING + `ENROLLMENT` token; outbox `enrollment.invited`, `offer.accepted` (HR, CEO) |
| decline | candidate (token) | DECLINED + reason; outbox `offer.declined` |
| expire | SYSTEM (hourly) | EXPIRED; token revoked; outbox `offer.expired` |
| extend | HR | new deadline (> now) + reason; EXPIRED → SENT; new token; outbox `offer.deadline_extended` (candidate) |

The **hold mirror** is handled inside `offers.service`: it calls `scheduler.hold()` and updates `offers.status` in one transaction. The Scheduled actions screen calls the same `offers.service.hold()` through a registered guard (`scheduler.registerGuards('offer.send', { onHold, onResume, onCancel })`), so both entry points stay consistent.

## 2. Enrollment

```mermaid
stateDiagram-v2
  [*] --> WAITING: offer accepted
  WAITING --> SUBMITTED: candidate submits (3 steps)
  SUBMITTED --> RETURNED: HR return (reason)
  RETURNED --> SUBMITTED: candidate resubmits
  SUBMITTED --> APPROVED: HR approve → employee created (locked)
```

- `ENROLLMENT` token: unlimited uses for 14 days (`enrollment.link_days`). Returning the form extends it by 7 days. An expired link shows *Link expired or used* with "Contact HR"; HR can **resend link** (new token).
- Daily reminder `enrollment.reminder` to the candidate at 10:00 while WAITING or RETURNED, at most 5 times. HR gets reminder `enrollment.review` while SUBMITTED.
- Approve is locked against concurrent edits: `updateMany where { id, status: 'SUBMITTED', version }`.

## 3. Approve → employee (sequence)

```mermaid
sequenceDiagram
  participant H as HR
  participant A as API
  participant DB as Postgres
  H->>A: POST /enrollments/:id/approve (Idempotency-Key)
  A->>DB: BEGIN
  A->>DB: enrollment SUBMITTED → APPROVED (version check)
  A->>DB: nextval('employee_code_seq') → SS-0115
  A->>DB: INSERT employees (PRE_JOINING, personal from enrollment, job from offer, nid_enc from candidate)
  A->>DB: INSERT employee_bank_accounts (encrypted) if given
  A->>DB: INSERT salary_structures (effective_from = joining_date) + lines from offer_lines
  A->>DB: INSERT id_card_requests (PENDING); reminder idcard.make → Marketing users
  A->>DB: audit · outbox employee.created, idcard.requested
  A->>DB: COMMIT
  A-->>H: employee { code, profileUrl }
  Note over A: 00:10 on joining date: employees.activate → ACTIVE, user + STAFF_INVITE, employee.account_created
```

If the email is already used by a staff user (an internal hire), the employee is linked to that user instead of creating a new one, and the EMPLOYEE role is added to the user's roles.

## 4. Appointment letter

```mermaid
flowchart LR
  T[Pick template: event letter.appointment, dept + designation → dept → default] --> R[Render with merge fields]
  R --> P[Preview on /app/employees/:id/letter]
  P -->|Edit this letter| E[One-off edit, audited]
  E --> P
  P -->|Send| S[appointment_letters row frozen · outbox letter.sent → email]
  P -->|Print| PR[Print CSS, A4]
```

A letter can be sent once per offer. **Resend** sends the same stored letter again (new notification, `resend:<n>`); it does not re-render.

## 5. ID card

```mermaid
stateDiagram-v2
  [*] --> PENDING: enrollment approved / HR reprint
  PENDING --> EXPORTED: Marketing exports CSV + ZIP
  EXPORTED --> DONE: Marketing marks done → idcard.ready email
  PENDING --> DONE: mark done without export (photo printed elsewhere)
  EXPORTED --> PENDING: re-export (included again)
```

Reminder `idcard.make` (Marketing users) stays open while any request is PENDING or EXPORTED; it shows "Make 3 ID cards" in the digest.

## 6. Salary revision

```mermaid
sequenceDiagram
  participant H as HR
  participant A as API
  participant DB as Postgres
  H->>A: POST /employees/:id/structures {effectiveFrom, lines, reason}
  A->>A: effectiveFrom ≥ current period start and ≥ 1st of the oldest open payroll month? else INVALID_STATE (use arrears)
  A->>DB: BEGIN; close current period (effective_to = from − 1); insert new structure + lines; audit (before/after lines); COMMIT
```

A revision that falls inside a payroll month that is already approved is refused. The difference is paid through an arrears run (D2 P5).

# D1 · P1 · 08 Notification and Template Engine

## 1. Concepts

| Concept | Where | Who changes it |
|---|---|---|
| **Event** (`offer.sent`) | Registered in code (`<module>.events.js`): key, category, audiences, variable schema (Zod), default delay. Mirrored in `notification_events` | Developer adds; admin enables/disables and edits delay |
| **Rule** (event × audience × channel) | `notification_rules` | Admin/HR toggles in the matrix screen |
| **Template** (per event × channel × locale, optional department/designation) | `message_templates` + versions | Admin/HR edits, previews, publishes |
| **Notification** (one message to one recipient on one channel) | `notifications` | Created by the engine; read-only log |
| **Reminder** (pending action) | `reminders` | Created and closed by business services; summarised in the daily digest |

Services never send messages directly. They call `emit(tx, eventKey, entity, variables)` inside their transaction, which writes an `outbox_events` row. Everything after that is asynchronous.

## 2. Pipeline

```mermaid
flowchart LR
  svc[Service<br/>emit in transaction] --> ob[(outbox_events)]
  ob --> relay[outbox relay<br/>every 2 s + on commit]
  relay --> d[notifications:dispatch]
  d --> res{event enabled?<br/>for each audience x channel rule}
  res -->|recipient lookup| rcpt[resolve recipients<br/>users by role/assignment,<br/>candidate, employee, bank]
  rcpt --> chk{address? consent?<br/>user channel enabled?}
  chk -->|no| skip[notification SKIPPED + reason]
  chk -->|yes| tpl[pick template version<br/>most specific match]
  tpl --> when[compute send time<br/>delay window + quiet hours]
  when --> row[(notifications PENDING<br/>dedupe_key unique)]
  row --> send[notifications:send<br/>delayed job, jobId = id]
  send --> ad[channel adapter]
  ad -->|ok| sent[SENT + attempt]
  ad -->|retryable| retry[backoff retry]
  ad -->|permanent| fail[FAILED + admin alert]
```

**Dedupe key**: `{eventKey}:{entityId}:{audience}:{recipientId}:{channel}[:{discriminator}]`. For example, `offer.sent:7c1…:CANDIDATE:9ab…:EMAIL`. A second dispatch of the same outbox row, or a retried job, hits the unique index and does nothing.

## 3. Recipient resolution (audiences)

| Audience | Resolves to |
|---|---|
| `CANDIDATE` | The application's candidate (email; WhatsApp phone if consented) |
| `HR`, `CEO`, `MARKETING` | Active users holding that global role (plus active delegates for CEO approval events) |
| `SUPERVISOR` | Users with `SUPERVISOR` on the circular's department |
| `ASSIGNED_SORTERS`, `PANEL`, `TECH_REVIEWERS` | Users assigned on that circular/interview (D1) |
| `EMPLOYEE` | The employee's login email (D2+) |
| `BANK` | `settings.bank.email` (D2), email channel only |

## 4. Channels

| Channel | Adapter | Address | Delivery status | Limits (BullMQ limiter) | Consent |
|---|---|---|---|---|---|
| EMAIL | Gmail API as `hr@` (service account, domain-wide delegation) | user/candidate email | SENT only (Gmail gives no delivery receipts); bounces read from `hr@` inbox later | 2 per second | Transactional; no opt-in needed |
| IN_APP | DB row | staff/employee user | READ when opened | — | — |
| WHATSAPP | Meta Cloud API `/{phone-id}/messages`, approved templates only | candidate phone (E.164) | SENT → DELIVERED → READ via webhook | 20 per second | Required: consent checkbox on the application form, stored with timestamp; "STOP" reply sets consent off |
| TELEGRAM | Bot API `sendMessage` | staff chat id from `user_channel_links` | SENT | 25 per second | Staff link it themselves (`/start <token>`); unlink anytime |

Channel switches have three levels, and all three must be on for a message to go out:
1. Integration enabled (`integration_credentials.is_enabled`). This is the WhatsApp master switch until Meta approves (Q36).
2. The event × audience × channel rule is enabled.
3. The recipient has an address on that channel, and for WhatsApp, has consented.

## 5. Templates

- **Syntax**: Handlebars in strict mode, with HTML-escaping by default. Helpers: `formatDate d "D MMM YYYY"`, `formatTime`, `formatDateTime`, `money amount` (→ `BDT 30,000.00`), `mapLink location`, `ifEquals`.
- **Variables** come from the event's Zod schema, e.g. for `interview.invited`: `candidate.firstName`, `circular.title`, `department.name`, `booking.url`, `booking.expiresAt`, `company.name`. Global variables available everywhere: `company.*`, `recipient.name`, `today`.
- **Layout**: email bodies are wrapped in a published `layout.email` template (logo, footer, address). Its version is also recorded on the notification.
- **Editor**: Tiptap rich text with a "Insert variable" menu built from the event schema; raw HTML view for admins; plain-text part generated from HTML if left empty.
- **Validation on publish**: the template is compiled. Every `{{path}}` must exist in the event's variable schema; unknown variables block publishing. Then it is rendered with the event's sample data.
- **Preview**: `POST /template-versions/:id/preview` with sample or real entity id → rendered subject/body; "Send test to me" sends to the editor's own email.
- **Versioning**: edit = new draft; publish = new active version; history and restore like forms. Each notification stores `template_version_id`, so "what exactly did we send" is always answerable.
- **Lookup order** (most specific wins): `(event, channel, locale, department, designation)` → `(event, channel, locale, department)` → `(event, channel, locale)` → `(event, channel, 'en')`. This is how appointment letters differ by department and role (Q22).
- **WhatsApp**: the body lives in Meta and is approved there. SAF stores `wa_template_name`, language and `wa_params` (ordered variable paths). The preview shows the approved text with values filled in.

## 6. Timing rules

```
sendAt = eventTime
fixed delay (min == max):        sendAt += min; if respectQuietHours and sendAt is in the quiet window → next 09:00 local
random window [min, max]:        allowed = minutes in [eventTime + min, eventTime + max] outside the quiet window (Asia/Dhaka)
                                 sendAt  = the k-th allowed minute, k = crypto.randomInt(count(allowed))
```

The random rule keeps both promises at once: inside the window (e.g. 20–48 h) **and** never in quiet hours (default 21:00–09:00). A 28-hour window always has at least 16 allowed hours. The helper is `pickRunAt()` in `lib/time.js` (spec and tests in [P4/04 §4](../phase-4-ceo-rejections/04-workflows.md)).

- **Delays that change business state** (sending the offer, the rejection, the bank email, pay slips) are not notification delays. They are **scheduled actions** ([09](09-queues-scheduler.md)), which can be held or cancelled. The action emits the event when it runs, and that event has no delay.
- Default windows (all editable in Settings): rejection 1,200–2,880 min (20–48 h); offer 600 min (10 h); pay slips 300 min (5 h) after the bank email.

## 7. Reminders and daily digest (Q43)

- A business service opens a reminder when a person must act: `reminders.open(tx, { kind, entity, recipientUserId, title, actionUrl })`. It closes it when the action is done: `reminders.close(tx, { kind, entity })`. Re-opening is a no-op thanks to the partial unique index.
- The **digest job** runs at `settings.reminders.digest_time` (default 10:00) on working days. Weekend days come from settings and holidays from the `holidays` table. For each user with ACTIVE reminders where `last_reminded_on` is not today, it sends **one** message per enabled channel, listing every pending item with its link. Then it increments `remind_count` and sets `last_reminded_on`.
- **Escalation**: when `remind_count` reaches `escalate_after` (default 3), HR gets one `reminder.escalated` notification for that item (the CEO's items go to HR as an FYI). `escalated_at` is set so it happens once.
- On the day the action is created, the person gets the immediate event notification; the digest starts the next working day.

## 8. Event catalogue and default channel matrix

E = email · A = in-app · W = WhatsApp (off until Meta approval) · T = Telegram (staff) · ⏱ = scheduled action or delay

| Event | Release | Audience → channels | Timing |
|---|---|---|---|
| `auth.invited`, `auth.password_reset_requested` | D1 | user → E | now |
| `reminder.digest` | D1 | user → E, A, T | daily 10:00 |
| `reminder.escalated` | D1 | HR → E, A | on 3rd ignored day |
| `integration.failed` | D1 | ADMIN → E, A | now |
| `circular.submitted` | D1 | HR → E, A, T (+ reminder) | now |
| `circular.published` / `circular.returned` | D1 | SUPERVISOR → E, A | now |
| `lead.received` | D1 | CANDIDATE → E (form link) | now |
| `application.received` | D1 | CANDIDATE → E, W | now |
| `sorting.requested` | D1 | ASSIGNED_SORTERS → E, A, T (+ reminder) | on circular close / batch |
| `shortlist.submitted` | D1 | HR, CEO → E, A, T (+ reminder) | now |
| `interview.invited` | D1 | CANDIDATE → E, W | on shortlist approval |
| `interview.booking_reminder` | D1 | CANDIDATE → E, W | 48 h after invite if not booked |
| `interview.booked` | D1 | CANDIDATE → E, W · PANEL → E, A, T | now |
| `interview.upcoming` | D1 | CANDIDATE → E, W · PANEL → A, T | 24 h before |
| `interview.feedback_requested` | D1 | PANEL → E, A, T (+ reminder) | at slot end |
| `ceo.interview_choice_requested` | D1 | CEO → E, A, T (+ reminder) | when some reviewers like |
| `final_interview.invited` | D1 | CANDIDATE → E, W | when routed to CEO |
| `ceo.decision_requested` | D1 | CEO → E, A, T (+ reminder) | after CEO interview |
| `rejection.not_shortlisted` | D1 | CANDIDATE → E | ⏱ 20–48 h |
| `rejection.after_interview` | D1 | CANDIDATE → E | ⏱ 20–48 h |
| `rejection.ceo_declined_interview` | D1 | CANDIDATE → E | ⏱ 20–48 h |
| `rejection.after_ceo` | D1 | CANDIDATE → E | ⏱ 20–48 h |
| `offer.form_requested` | D2 | CEO → A, T (+ reminder) | on Select |
| `offer.sent` | D2 | CANDIDATE → E, W | ⏱ 10 h after CEO submits |
| `offer.response_reminder` | D2 | CANDIDATE → E, W | daily until deadline |
| `offer.accepted` / `offer.declined` / `offer.expired` | D2 | HR, CEO → E, A | now |
| `enrollment.submitted` | D2 | HR → E, A | now |
| `letter.sent` | D2 | CANDIDATE → E (template-built letter) | on HR send |
| `idcard.requested` | D2 | MARKETING → E, A, T (+ reminder) | on enrollment approval |
| `idcard.ready` | D2 | EMPLOYEE → E | on mark done |
| `employee.account_created` | D2 | EMPLOYEE → E | on joining date |
| `payroll.attendance_due`, `payroll.import_failed`, `payroll.kpi_missing` | D2 | HR → E, A | on the 2nd |
| `payroll.ready_for_review` | D2 | HR → E, A (+ reminder) | after compute |
| `payroll.approval_requested` | D2 | CEO → E, A, T (+ reminder) | after HR submits |
| `payroll.approved` | D2 | HR → E, A | now |
| `bank_sheet.preview` | D2 | HR, CEO → E, A | 2 days before send |
| `bank_sheet.send_now_required` | D2 | CEO → E, A, T (+ reminder) | approval after send date |
| `bank_sheet.sent` | D2 | BANK → E (attachment) · HR, CEO → A | ⏱ 10th 10:00 (or previous working day) |
| `payslip.sent` | D2 | EMPLOYEE → E (PDF) | ⏱ 5 h after bank email |

Each phase's `05-notifications.md` lists the variables for its events.

## 9. Retry and failure

| Error | Examples | Handling |
|---|---|---|
| Retryable | Network error, HTTP 429/5xx, Gmail `rateLimitExceeded` | BullMQ retry, exponential backoff 1 min → 2 → 4 → 8 → 16 min (5 attempts); `attempt_count` and attempt rows updated |
| Permanent | Invalid address, WhatsApp template not approved, Telegram user blocked bot | FAILED immediately; `integration.failed` to Admin once per hour per cause; Telegram "blocked" disables that link |
| Render error | Template uses a variable missing in data | FAILED; blocked earlier by publish validation, so this indicates a code bug |

Admins see the delivery log (filters: event, channel, status, recipient, date). Each row has a "Resend" button, which creates a new notification with discriminator `resend:<n>`.

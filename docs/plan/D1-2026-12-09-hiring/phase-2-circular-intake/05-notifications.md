# D1 · P2 · 05 Notifications, Reminders, Jobs

Engine: [P1/08](../phase-1-foundation/08-notifications-templates.md) · queues: [P1/09](../phase-1-foundation/09-queues-scheduler.md). Every event below is registered in code (`modules/<x>/events.js`) with a Zod variable schema and sample data, and seeded in `notification_events`, `notification_rules` and default templates (H-25 replaces the wording with HR's).

Global variables available in every template: `company.name`, `company.address`, `company.jobsUrl`, `recipient.name`, `today`.

## 1. Events

| Event | Audience → channels (default) | Trigger | Variables (besides globals) | Template PNG |
|---|---|---|---|---|
| `circular.submitted` | HR → E, A, T | submit / resubmit | `circular.title`, `circular.code`, `department.name`, `submittedBy.name`, `actionUrl` | — |
| `circular.returned` | creator → E, A | HR return | `circular.title`, `returnComment`, `actionUrl` | — |
| `circular.published` | creator, dept supervisors → E, A | HR approve | `circular.title`, `jobUrl`, `deadline`, `actionUrl` | — |
| `circular.closed` | creator, HR → A | close / deadline | `circular.title`, `applicationsCount`, `unsortedCount`, `actionUrl` | — |
| `sorting.requested` | ASSIGNED_SORTERS → E, A, T | close with unsorted > 0 | `circular.title`, `unsortedCount`, `actionUrl` | — |
| `lead.received` | sender → E (reply in thread) | lead stored, not skipped | `lead.fromName`, `apply.url`, `apply.expiresAt`, `circular.title?` | *2 Email lead auto-reply* |
| `lead.apply_link` | given email → E | HR "Send apply link to …" | same as above | *2 Email lead auto-reply* |
| `application.received` | CANDIDATE → E, W | submit | `candidate.firstName`, `circular.title`, `department.name`, `status.url`, `appliedAt` | *1 Application received*, *WhatsApp greeting* |
| `application.status_link_resent` | CANDIDATE → E | duplicate submit | `candidate.firstName`, `circular.title`, `status.url` | (layout of 1) |
| `export.ready` | requesting user → A | CSV built | `export.name`, `download.url`, `expiresAt` | — |

The WhatsApp template for `application.received` is `saf_application_received` with params `[candidate.firstName, circular.title, status.url]`. It is stored in `wa_template_name`/`wa_params` and stays off until Meta approves it (Q36).

**Dedupe keys** (`notifications.dedupe_key`): `<event>:<entityId>:<audience>:<channel>:<recipientId>`. For `lead.received` the key also includes the lead id, so one message gets one reply.

## 2. Reminders

| Kind | Opened when | Recipient | Closed when | Title in digest / My tasks |
|---|---|---|---|---|
| `circular.approve` | submit / resubmit | every active HR user | approve / return | "Approve circular: {{title}}" |
| `applications.sort` | first application on a circular with sorters, or sorter assigned while unsorted > 0 | each assigned CV sorter | no APPLIED application left unsorted on that circular | "Sort {{n}} applications: {{title}}" |

Escalation after 3 ignored working days goes to HR ([P1/08 §7](../phase-1-foundation/08-notifications-templates.md)). The digest groups multiple items per user into one message.

## 3. Jobs

| Job (queue) | Schedule | Does | Idempotency |
|---|---|---|---|
| `gmail.poll` (integrations) | every `intake.poll_minutes` | Intake as in [04 §4](04-workflows.md) | unique `gmail_message_id`; job scheduler dedupes runs |
| `circulars.close_expired` (maintenance) | 00:05 daily Dhaka | Close past-deadline circulars | `close()` checks status PUBLISHED |
| `export.csv` (documents) | on request | Build CSV with an `exceljs` stream writer → MinIO → `export.ready` | jobId = export id |

## 4. Channel rules applied here

- WhatsApp is sent to a candidate only when `candidates.whatsapp_consent = true`, the channel is enabled in settings, and the rule is on. Otherwise the notification row is SKIPPED with a reason, visible in the delivery log ("No WhatsApp consent").
- `lead.received` sets `In-Reply-To`/`References` and the Gmail `threadId`, so the reply stays in the candidate's thread.
- Candidate emails go from `hr@` with `Reply-To: jobs@`, so replies come back into intake. They are stored as new leads, and HR sees them on the Email leads screen.

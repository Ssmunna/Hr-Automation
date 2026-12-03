# D1 · P5 · 02 Modules: Admin Editors & Channels

Cards H-18 … H-22 ([00-scope](../00-scope.md)). Day: Mon 7 – Tue 8 Dec. This phase puts the platform built in P1 (forms, templates, rules, scheduled actions, audit) behind screens. It also adds Telegram for staff and the WhatsApp adapter (built but switched off), the My Tasks home page and global search, plus the job that anonymises candidate data.

Design PNGs: [design §9](../../design/00-design-implementation.md) rows H-18 … H-22.

## 1. Form editor (H-18)

The backend is done in P1 ([P1/07](../phase-1-foundation/07-form-builder.md)); this card builds the UI.

| Screen | PNG | Behaviour |
|---|---|---|
| Forms | *Forms.png* | Forms grouped by purpose (Circular, Application, Interview feedback, Tech review; Enrollment and Offer appear in D2): name, department variant, published version, "Draft v4" badge, last change |
| Form editor | *Form editor.png* | Top bar: "v3 Published · editing Draft v4", Preview, Publish. Left: ordered field list (label, type icon, key in mono, Required / Sensitive / System badges, Move up / Move down / Edit / Remove). "Add field" opens a type picker with the 16 types |
| Field drawer | *Form editor with field drawer.png* | Label, key (auto from label, editable until the first publish of that key), help, required, sensitive, type settings (options, min/max, accept, max size), "Show only if" (field + equals / in / not empty) |
| Publish dialog | *Form editor with publish dialog.png* | Change note required; diff list: "1 field added · 1 label changed · 1 field removed"; Publish |
| Version history | *Form editor with version history.png* | Versions with publisher, time, note; read-only view; "Restore as draft" |

Rules enforced by the API and shown in the UI:
- System fields have a lock icon. They can be relabelled and moved, but not removed, made optional or changed in type.
- Re-adding a removed key with a different type is blocked.
- Publishing with no changes is blocked ("Nothing to publish").
- Only one draft can exist. Two editors at once get `CONFLICT` on save (draft `version`), and the UI says "Someone else saved this draft. Reload."

Seeds (H-25 adjusts them with HR):
- `circular` (fields in [P2/02 §2](../phase-2-circular-intake/02-modules.md));
- `application.default` ([P2/02 §4](../phase-2-circular-intake/02-modules.md));
- `interview_feedback` and `tech_review` ([P3/02 §7](../phase-3-sorting-interviews/02-modules.md)).

## 2. Template editor (H-19)

| Screen | PNG | Behaviour |
|---|---|---|
| Templates | *Templates.png* | Grouped by category (Recruitment, Interview, Selection, Rejection, System…): name, event, channel icon, locale, department/designation variant, published version, enabled toggle |
| Template editor | *Template editor.png* | Subject + Tiptap body; **Insert variable** menu from the event's variable schema; raw HTML tab (Admin only); plain-text part (auto if empty); right pane **Preview** with "Sample data" or "Real record" (search an application / interview); **Send test to me**; versions; Publish (change note) |
| Error state | *Template editor with error.png* | Unknown variable underlined in red, publish disabled, message "{{candidate.salary}} is not available for this event" |
| WhatsApp variant | *WhatsApp template.png* | Read-only approved text from Meta, `wa_template_name`, language, parameter mapping table (`{{1}}` → `candidate.firstName`…), approval status badge |

Publish checks:
1. Strict Handlebars compile.
2. Every variable exists in the event schema.
3. Render with sample data.
4. Forbidden words for pre-selection events ([P3/05 §1](../phase-3-sorting-interviews/05-notifications.md)).
5. A layout template must contain `{{{body}}}`.

**Variants:** "Add department/designation variant" copies the template with a department (and designation key). The most specific variant wins ([P1/08 §5](../phase-1-foundation/08-notifications-templates.md)); this matters mostly for D2 appointment letters.

Share-text templates (`share.facebook`, `share.linkedin`, `share.bdjobs`) also live here, under Recruitment.

## 3. Notification rules, scheduled actions, delivery log (H-20)

**Notification rules** (*Notification rules.png*), at `/app/admin/notifications`:
- A matrix with one row per event, grouped by category. Columns are audience × channel (Email, In-app, WhatsApp, Telegram), each a toggle; cells that make no sense are disabled (e.g. Telegram × Candidate).
- Each row has an event enable switch and, for delayed events, the delay window (min/max minutes) plus "Respect quiet hours".
- The WhatsApp column header shows "Off until Meta approves" while `channels.whatsapp_enabled = false`.
- Saving writes `notification_rules` / `notification_events` and an audit row. The change applies to the next dispatch.

**Scheduled actions** (*Scheduled actions.png*), at `/app/admin/scheduled` (`job.monitor`; HR and CEO can act):
- Table: type (Send rejection, Complete interview; D2 adds offer, bank sheet, pay slips), record link, run time ("10 Dec 2026, 9:00 AM · in 18 h"), status, attempts, last error.
- Filters: type, status, date range. Bulk Hold / Cancel by filter (reason required).
- Row actions: Hold / Resume / Cancel / Run now (reason for hold and cancel). Run now is refused in quiet hours for candidate-facing types.

**Delivery log** (*Delivery log with message drawer.png*), at `/app/admin/deliveries`:
- Every notification: event, channel icon, recipient (masked phone), status (Pending · Sent · Delivered · Read · Failed · Skipped with reason), time, attempts.
- The drawer shows the rendered subject and body, the template version, and the attempts with provider response.
- **Resend** creates a new notification with dedupe suffix `resend:<n>`.
- Filters: event, channel, status, recipient, date.

## 4. Channels (H-21)

**Telegram (staff only, Q35)**
- Setup: Admin pastes the bot token on Integrations (stored encrypted in `integration_credentials`). "Test connection" calls `getMe`. Saving registers the webhook `https://saf.<domain>/webhooks/telegram` with a random `secret_token`.
- Linking: the user menu has "Connect Telegram", which creates a `TELEGRAM_LINK` token (15 min, one use) and shows a button and QR code for `https://t.me/<bot>?start=<token>`.
  - The bot receives `/start <token>`, verifies it, creates `user_channel_links` (TELEGRAM, chat id), and replies "Connected to SAF as Safwana Rahman. You'll get your daily tasks here."
  - `/stop` or "Disconnect" in SAF removes the link.
  - A `403 bot was blocked` while sending disables the link (`is_enabled = false`) and notifies the user in-app.
- Messages are plain text with links (*Telegram digest (plain text).png*): the digest lists items with a "waiting N days" note and one link each. Approvals themselves happen in SAF; Telegram carries the link, which opens SAF (login if needed).

**WhatsApp (built, off — Q36)**
- The adapter sends Meta Cloud API template messages: `POST /{phone-number-id}/messages`, type `template`, with `wa_template_name`, language and params in order.
- Webhook `/webhooks/whatsapp`:
  - `GET` verification with the verify token;
  - `POST` checks `X-Hub-Signature-256` against the app secret and then updates statuses by `provider_message_id` (sent → delivered → read, failed with the error code);
  - an inbound "STOP" from a candidate's number sets `whatsapp_consent = false` and writes a consent row with source `WHATSAPP_STOP`.
- The kill switch `channels.whatsapp_enabled` (default false): while off, every WhatsApp notification is SKIPPED with reason "WhatsApp off".
- Turning it on requires Meta verification done and each template's status APPROVED, which the Integrations screen shows per template. Then, in the Integrations drawer, set phone number id, WABA id, token, app secret and verify token, and press "Test" (sends `hello_world` to the admin's own number).

**Integrations screen** (*Integrations with configure drawer.png*):
- Cards for Gmail (send as `hr@`, read `jobs@`), WhatsApp, Telegram, Project tracker (D2), EZ HR (D2).
- Each card shows status (Connected · Not configured · Error), last successful check or sync, "Test connection", a "Configure" drawer (secrets shown as •••• after saving, write-only) and recent sync runs.

## 5. My Tasks, audit, global search, anonymisation (H-22)

**My Tasks** (`/app`, home page for all staff; *My tasks HR/CEO/CV sorter/acting for the CEO/empty state.png*):
- The current user's ACTIVE reminders grouped by kind, in this order: Approve circular · Approve shortlist · Sort applications · Give feedback · Decide on final interview · Final decision (CEO) · Re-invite or reject · Routing blocked (D2 adds payroll items).
- Group header "Approve shortlist · 1"; card with title, sub-line, "Waiting 6 h" and the action button (Review / Open).
- "Escalated to HR" amber badge when `escalated_at` is set (HR also sees escalated items of others in a separate "Escalated" group).
- Empty state: "You're all caught up".
- The header chip "My tasks 4" uses `GET /tasks/mine/count` (polled every 30 s).

**Audit log** (`/app/audit`, *Audit log with change drawer.png*): filters by entity type, entity id, user, action, date. Rows show time, actor ("System", or "Imtiaz on behalf of CEO"), action, entity link and reason. The drawer shows before/after as a field diff (sensitive values masked). Keyset pagination.

**History drawer** (reused on application, circular, shortlist, interview): the timeline from audit + status history, as on *Style guide components.png*.

**Global search** (`Ctrl K` / `⌘K`, header search box): a shadcn `Command` dialog. Groups: Candidates (shows the application rows the user may open), Circulars, Employees (D2). At most 5 per group, ≥ 2 characters, 250 ms debounce. Enter opens the record; arrow keys move between results. Results are permission-filtered by the same query filters as the lists, so search never reveals more than the lists do.

**Anonymisation job** (`candidates.anonymize`, 03:30 daily): see [P2/03 §6](../phase-2-circular-intake/03-database.md). It processes candidates whose every application is REJECTED or WITHDRAWN with `status_changed_at` older than `retention.candidate_months` (12), 200 per run. Each candidate is handled in its own transaction:
- PII is overwritten;
- answers are blanked;
- files are soft-deleted (MinIO object removal is queued);
- lead snippets are cleared;
- one audit row is written with actor SYSTEM.

Notifications to that candidate keep status and timestamps, but `body`, `variables` and `to_address` are cleared.

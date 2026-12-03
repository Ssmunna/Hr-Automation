# D1 · P5 · 04 Workflows: Channels, Publishing, Anonymisation

## 1. Telegram linking

```mermaid
sequenceDiagram
  participant U as Staff user
  participant W as SAF web
  participant A as API
  participant T as Telegram
  U->>W: Connect Telegram
  W->>A: POST /me/channels/telegram/link
  A-->>W: { deepLink: https://t.me/<bot>?start=<token>, expiresAt } (token TELEGRAM_LINK, 15 min, 1 use)
  U->>T: opens link → presses Start
  T->>A: POST /webhooks/telegram (secret_token header) { message: "/start <token>", chat.id }
  A->>A: verify secret + token → upsert user_channel_links (TELEGRAM, chat id) · audit
  A->>T: sendMessage "Connected to SAF as Safwana Rahman"
  W->>A: GET /me/channels (polls every 3 s while the dialog is open) → linked ✓
```

Errors:
- Expired or used token: the bot replies "This link has expired. Open SAF and press Connect Telegram again."
- A chat id already linked to another user: refused ("This Telegram account is already connected to another SAF user").

## 2. WhatsApp message lifecycle

```mermaid
stateDiagram-v2
  [*] --> SKIPPED: whatsapp off / no consent / rule off
  [*] --> PENDING: dispatch
  PENDING --> SENDING
  SENDING --> SENT: Meta 200 (wamid stored)
  SENDING --> FAILED: permanent error (template not approved, invalid number)
  SENDING --> PENDING: retryable (429/5xx) — backoff
  SENT --> DELIVERED: webhook status delivered
  DELIVERED --> READ: webhook status read
  SENT --> FAILED: webhook status failed
```

Webhook processing goes to queue `integrations:whatsapp.status`. Each event is idempotent on (`wamid`, status), and status never moves backwards (READ is not overwritten by a late DELIVERED).

## 3. Template publish

```mermaid
flowchart TD
  E[Edit draft] --> C{Compile strict Handlebars}
  C -- error --> X[Show error, publish disabled]
  C -- ok --> V{All variables in event schema?}
  V -- no --> X
  V -- yes --> F{Forbidden words for this event?}
  F -- yes --> X
  F -- no --> R{Render with sample data}
  R -- error --> X
  R -- ok --> P[Publish: old version ARCHIVED, draft PUBLISHED, change note, audit]
```

The same checks run server-side on `POST /template-versions/:id/publish`. The UI calls `POST /template-versions/:id/validate` while typing (debounced 600 ms) to show errors early.

## 4. Scheduled action operations from the screen

Hold, resume, cancel and run-now call `scheduler.service` ([P1/09 §3](../phase-1-foundation/09-queues-scheduler.md)). Type-specific guards are registered by the owning module:

```js
// modules/rejections/index.js
scheduler.registerGuards('rejection.send', {
  canRunNow: (action, now) => !inQuietHours(now) || AppError.invalidState('Quiet hours: this would reach the candidate at night'),
  onCancel: async (tx, action) => { /* nothing: application stays REJECTED, email never sent */ },
});
// modules/interviews/index.js
scheduler.registerGuards('interview.complete', {
  canRunNow: (action, now) => now >= action.runAt || AppError.invalidState('The interview has not ended yet'),
});
```

## 5. Anonymisation

```mermaid
sequenceDiagram
  participant J as maintenance:candidates.anonymize (03:30)
  participant DB as Postgres
  participant M as MinIO
  J->>DB: select ≤200 eligible candidate ids
  loop each candidate
    J->>DB: BEGIN
    J->>DB: candidates: full_name='Anonymised', email='anon+<id>@invalid', phone/address/father/nid* = NULL, anonymized_at=now()
    J->>DB: form_submissions.answers='{}', answers_enc=NULL (their applications)
    J->>DB: files.deleted_at=now() for CVs + lead attachments; leads.body_snippet=NULL, from_name=NULL
    J->>DB: notifications body/variables/to_address=NULL for this candidate
    J->>DB: audit (SYSTEM, 'candidate.anonymize'); COMMIT
    J->>M: queue object deletes (maintenance:files.purge, retried)
  end
```

Lead `from_email` is replaced with the same `anon+<id>@invalid` value, so the unique Gmail id stays but the address is gone. Backups older than 30 days roll off, which completes the erasure (documented in [P1/10](../phase-1-foundation/10-security-audit-backup.md)).

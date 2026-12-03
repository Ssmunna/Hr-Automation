# D1 · P5 · 05 Notifications: Channel Adapters, Digest

## 1. Adapters (`apps/api/src/integrations/*`)

All adapters implement `send(notification) → { providerMessageId }` and throw `RetryableError` / `PermanentError` ([P1/08 §9](../phase-1-foundation/08-notifications-templates.md)).

| Adapter | Provider call | Rate limit (BullMQ group) | Permanent errors |
|---|---|---|---|
| `email` (D1 P1) | Gmail API `users.messages.send` as `hr@` | 2/s | invalid address, `400 invalidArgument` |
| `in_app` (P1) | DB only | — | — |
| `telegram` | `POST https://api.telegram.org/bot<token>/sendMessage` `{ chat_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }` | 25/s overall, 1/s per chat | 403 blocked → disable link; 400 chat not found |
| `whatsapp` | `POST https://graph.facebook.com/v21.0/<phone-number-id>/messages` template message | 20/s | 131026 (undeliverable), 132001 (template missing), 132000 (param count), 470 (outside window) |

The Graph API version is a setting (`channels.whatsapp_api_version`, default `v21.0`), so upgrading needs no code change.

## 2. Telegram formatting

- Text is rendered from the template's `body_text` (TELEGRAM channel), HTML-escaped. Only `<b>`, `<i>` and `<a href>` are allowed.
- The digest (*Telegram digest (plain text).png*):

```
SAF · Your tasks for Tue 8 Dec

• Approve shortlist: Digital Marketing Executive (waiting 6 h)
  https://saf.example.com/app/circulars/…/shortlist
• Give feedback: Tanvir Ahmed, Backend Engineer (waiting 1 day)
  https://saf.example.com/app/interviews/…/feedback

Open My tasks: https://saf.example.com/app
```

## 3. Events added in this phase

| Event | Audience → channels | Trigger |
|---|---|---|
| `channel.telegram_linked` | user → A | link created |
| `channel.telegram_disabled` | user → A, E | bot blocked by the user |
| `template.published` | ADMIN, HR → A | template published (who, which, note) |
| `form.published` | ADMIN, HR → A | form published |
| `integration.failed` | ADMIN → E, A | any adapter or poll failure (throttled 1/h per cause; P1) |
| `candidate.anonymized_batch` | ADMIN → A | nightly job finished with count > 0 |

## 4. Jobs

| Job | Schedule | Notes |
|---|---|---|
| `candidates.anonymize` | 03:30 daily | 200 per run; reruns next day if more remain |
| `files.purge` | on demand from anonymisation / file deletes | MinIO `removeObject`; retried 5× |
| `whatsapp.status` | webhook-driven | idempotent per (`wamid`, status) |
| `integrations.health` | every 30 min | Gmail token refresh check, Telegram `getMe`, WhatsApp phone number status; updates the Integrations cards |

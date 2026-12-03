# D1 · P5 · 06 API: Admin Editors & Channels

Form and template endpoints were defined in P1 ([P1/07](../phase-1-foundation/07-form-builder.md), [P1/04 §5](../phase-1-foundation/04-backend-structure.md)). This file lists the full set the P5 screens use, including the P1 routes.

## 1. Forms (`form.manage`)

| Method · path | Body | Returns | Errors |
|---|---|---|---|
| `GET /forms` | `purpose?` | forms with published version + draft flag | — |
| `GET /forms/:id` | — | definition + published snapshot + draft (fields) | — |
| `POST /forms/:id/draft` | — | draft (copied from published if none) | — |
| `POST /form-versions/:id/fields` | field | field | `VALIDATION_FAILED`, `CONFLICT` (key exists / type change on reused key) |
| `PATCH /form-versions/:id/fields/:fieldId` | partial field + `version` | field | `INVALID_STATE` (system field rule), `CONFLICT` |
| `DELETE /form-versions/:id/fields/:fieldId` | — | 204 | `INVALID_STATE` (system field) |
| `POST /form-versions/:id/fields/reorder` | `{ fieldIds[] }` | fields | — |
| `GET /form-versions/:id/diff` | — | `{ added[], removed[], changed[{ key, changes }] }` vs published | — |
| `POST /form-versions/:id/publish` | `{ changeNote }` | published version | `INVALID_STATE` (nothing to publish) |
| `GET /forms/:id/versions` | — | history | — |
| `POST /form-versions/:id/restore` | — | new draft | `CONFLICT` (draft exists) |

## 2. Templates (`template.manage`)

| Method · path | Body | Returns | Errors |
|---|---|---|---|
| `GET /templates` | `category?, eventKey?, channel?` | list | — |
| `POST /templates` | `{ eventKey, channel, locale, departmentId?, designationKey?, name }` (variant) | template + empty draft | `CONFLICT` (slot exists) |
| `GET /templates/:id` | — | template + versions | — |
| `POST /templates/:id/versions` | `{ subject?, bodyHtml?, bodyText?, waTemplateName?, waLanguage?, waParams? }` | draft (one per template) | — |
| `PATCH /template-versions/:id` | same | draft | `INVALID_STATE` (published) |
| `POST /template-versions/:id/validate` | — | `{ ok, errors[{ message, path, position }] }` | — |
| `POST /template-versions/:id/preview` | `{ sample: true }` or `{ entityType, entityId }` | `{ subject, html, text }` | `NOT_FOUND` (record not visible) |
| `POST /template-versions/:id/test-send` | — | 202 (to the editor's own email / Telegram) | — |
| `POST /template-versions/:id/publish` | `{ changeNote }` | published | `VALIDATION_FAILED` (checks) |
| `PATCH /templates/:id` | `{ isEnabled }` | template | — |
| `GET /events` | — | event catalogue with variable schema (for the variable menu) | — |

## 3. Rules, scheduled actions, deliveries

| Method · path | Permission | Body / query | Returns |
|---|---|---|---|
| `GET /notification-rules` | `notification_rule.manage` | — | events × rules matrix + delay settings |
| `PATCH /notification-rules` | same | `{ changes: [{ eventKey, audience, channel, isEnabled }] }` (batch) | matrix |
| `PATCH /notification-events/:key` | same | `{ isEnabled?, delayMinMinutes?, delayMaxMinutes?, respectQuietHours? }` | event |
| `GET /scheduled-actions` | `job.monitor` | `type, status, from, to, entityType, entityId, page` | rows with record link |
| `POST /scheduled-actions/:id/hold` · `/resume` · `/cancel` · `/run-now` | HR, CEO, Admin (`job.monitor` + type guard) | `{ reason }` for hold/cancel | action |
| `POST /scheduled-actions/bulk` | HR | `{ op: 'hold'\|'cancel', filter: { type, status, from, to }, reason }` | `{ affected }` |
| `GET /notifications` | `notification_rule.manage` | `event, channel, status, recipient, from, to, after` (keyset) | delivery log rows |
| `GET /notifications/:id` | same | — | rendered message + attempts |
| `POST /notifications/:id/resend` | same | — | new notification |
| `GET /notifications/mine` · `POST /notifications/:id/read` · `POST /notifications/read-all` | any user | — | inbox (P1) |

## 4. Channels and integrations

| Method · path | Permission | Body | Returns |
|---|---|---|---|
| `GET /me/channels` | any user | — | linked channels |
| `POST /me/channels/telegram/link` | any staff | — | `{ deepLink, expiresAt }` |
| `DELETE /me/channels/telegram` | any staff | — | 204 |
| `GET /integrations` | `integration.manage` | — | cards: status, last check, recent runs |
| `PUT /integrations/:key` | `integration.manage` | provider config (secrets write-only) | card |
| `POST /integrations/:key/test` | `integration.manage` | — | `{ ok, detail }` or `INTEGRATION_FAILED` |
| `GET /integrations/whatsapp/templates` | `integration.manage` | — | Meta template names + approval status |
| `POST /webhooks/telegram` | `X-Telegram-Bot-Api-Secret-Token` | Telegram update | 200 always (errors logged) |
| `GET /webhooks/whatsapp` | `hub.verify_token` | verification | `hub.challenge` |
| `POST /webhooks/whatsapp` | `X-Hub-Signature-256` | Meta payload | 200 (queued) |

## 5. Tasks, audit, search

| Method · path | Permission | Query | Returns |
|---|---|---|---|
| `GET /tasks/mine` | any staff | — | groups `[{ kind, label, items[{ title, subtitle, actionUrl, waitingSince, escalated }] }]` |
| `GET /tasks/mine/count` | any staff | — | `{ count }` |
| `GET /tasks/escalated` | HR | — | escalated items of other users |
| `GET /audit` | `audit.view` | `entityType, entityId, actorId, action, from, to, after` | rows (keyset) |
| `GET /audit/:id` | `audit.view` | — | before/after diff (masked) |
| `GET /search` | any staff | `q (2–100)` | `{ candidates[], circulars[], employees[] }` (≤5 each, permission-filtered) |

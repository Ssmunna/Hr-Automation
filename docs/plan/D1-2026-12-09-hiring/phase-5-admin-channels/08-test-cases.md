# D1 · P5 · 08 Test Cases: Admin Editors & Channels

Form engine and template engine cases already in P1 ([P1/13](../phase-1-foundation/13-test-cases.md) FB-*, NT-*) are not repeated here.

## Form editor UI (H-18)

| ID | Type | Case | Expected |
|---|---|---|---|
| FE-01 | E | HR adds "Can join within 30 days" (Yes/No) to `application.default` and publishes with a note | v(n+1) published; the apply page shows the field; old applications still render with their version |
| FE-02 | I | Remove a system field | `INVALID_STATE` |
| FE-03 | I | Publish with no changes | `INVALID_STATE` "Nothing to publish" |
| FE-04 | I | Two editors save the same draft | Second → `CONFLICT` |
| FE-05 | I | Diff endpoint after add + relabel + remove | Lists exactly those three changes |
| FE-06 | E | Version history → Restore as draft | Draft equals the chosen version |

## Template editor UI (H-19)

| ID | Type | Case | Expected |
|---|---|---|---|
| TE-01 | I | Draft uses `{{candidate.salary}}` | validate → error with position; publish → 400 |
| TE-02 | I | Preview with a real application the user can see / cannot see | Rendered / 404 |
| TE-03 | I | Test send | Email to the editor only; the notification has `entity_type = TemplateTest`, so it never appears in any candidate's Messages tab |
| TE-04 | I | Engineering variant of `interview.invited` | An Engineering circular uses the variant; others use the default |
| TE-05 | E | Error state | Matches *Template editor with error.png* |

## Rules, scheduled actions, delivery log (H-20)

| ID | Type | Case | Expected |
|---|---|---|---|
| RS-01 | I | Turn off CANDIDATE × EMAIL for `rejection.after_interview`, then reject after an interview | No action scheduled; UI state OFF |
| RS-02 | I | Toggle WhatsApp for `application.received` while `whatsapp_enabled=false` | Next dispatch SKIPPED "WhatsApp off" |
| RS-03 | I | Bulk hold of all `rejection.send` actions due tomorrow | All ON_HOLD with the reason; audit per action |
| RS-04 | I | Run now on `interview.complete` before `ends_at` | `INVALID_STATE` |
| RS-05 | I | Resend a failed email | New notification `resend:1`; the original stays FAILED |
| RS-06 | I | Supervisor opens the delivery log | 403 |

## Channels (H-21)

| ID | Type | Case | Expected |
|---|---|---|---|
| CH-01 | I | Telegram webhook without / with a wrong secret token | 401, nothing processed |
| CH-02 | I | `/start <valid token>` | Link created; confirmation sent (fake Telegram); token used |
| CH-03 | I | `/start <expired token>` | No link; "expired" reply |
| CH-04 | I | Same chat id linked to a second user | Refused |
| CH-05 | I | Telegram send → 403 blocked | Link disabled; `channel.telegram_disabled` in-app |
| CH-06 | I | Digest for a user with Telegram linked and 2 reminders | One Telegram message listing both; `last_reminded_on` = today; a second run sends nothing |
| CH-07 | I | WhatsApp webhook with a bad signature | 401 |
| CH-08 | I | WhatsApp statuses delivered then read, and a late "delivered" after read | Final status READ |
| CH-09 | I | Inbound "STOP" from a candidate's number | `whatsapp_consent=false`; consent row `WHATSAPP_STOP` |
| CH-10 | I | WhatsApp adapter with param count mismatch (132000) | FAILED permanent, no retry; `integration.failed` throttled |

## Tasks, audit, search, anonymisation (H-22)

| ID | Type | Case | Expected |
|---|---|---|---|
| TS-01 | I | HR with 4 reminders of 3 kinds | `/tasks/mine` groups match *My tasks HR.png* order; count 4 |
| TS-02 | I | Escalated reminder | `escalated: true`; visible to HR under "Escalated" |
| TS-03 | I | Delegate during delegation | Sees CEO decision items with the "acting on behalf" banner |
| TS-04 | I | Search "farz" as a sorter assigned only to circular A | Only candidates of circular A |
| TS-05 | I | Search for an anonymised candidate | Not found |
| TS-06 | I | Audit drawer of an application edit with NID changed | NID shown masked in before/after |
| TS-07 | I | Anonymise: candidate rejected 13 months ago / one with a 6-month-old application | Anonymised (PII null, answers `{}`, files deleted, audit) / untouched |
| TS-08 | I | Anonymisation job interrupted after 50 of 200 | The 50 are complete (per-candidate transactions); the rest are processed next run |
| TS-09 | E | `Ctrl K` → type → arrow keys → Enter | Opens the application detail |

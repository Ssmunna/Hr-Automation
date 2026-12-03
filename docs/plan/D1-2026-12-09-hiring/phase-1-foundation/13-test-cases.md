# D1 · P1 · 13 Test Cases (Foundation)

Level: U = unit · I = integration (API + DB) · J = job (BullMQ + DB) · E = end-to-end.

## Auth and access

| ID | Level | Case | Expected |
|---|---|---|---|
| AU-01 | I | Invited user opens invite link, sets a 10+ char password | Status ACTIVE; session cookie set (`HttpOnly`, `Secure`, `SameSite=Lax`); token marked used |
| AU-02 | I | Same invite link used again | 410 `TOKEN_INVALID` |
| AU-03 | I | 5 wrong passwords, then the right one | 6th attempt rejected while locked; `auth.locked` audit row |
| AU-04 | I | Forgot password for an unknown email | 200, no email sent, no timing difference beyond noise |
| AU-05 | I | POST without `X-Requested-With` header | 403 |
| AU-06 | I | Admin disables a user with 2 open sessions | Both sessions revoked; next request 401 |
| AC-01 | I | Supervisor of Engineering lists circulars | Only Engineering rows (scope filter) |
| AC-02 | I | Supervisor of Engineering opens a Marketing record by id | 404 `NOT_FOUND` (not 403) |
| AC-03 | I | Admin calls any payroll endpoint | 403 (separation of duties) |
| AC-04 | I | CEO delegates `payroll.approve` to HR head for 3 days; HR head approves on day 2 | Allowed; audit `on_behalf_of_user_id` = CEO |
| AC-05 | I | Same delegate tries on day 4, or after revoke | 403 |
| AC-06 | I | Role permission changed | Effective permissions change within one request (cache invalidated) |
| AC-07 | U | Delegation with start ≥ end, or to self | Rejected by Zod and by DB CHECK |

## Forms

| ID | Level | Case | Expected |
|---|---|---|---|
| FB-01 | U | Each field type with valid and invalid values (table-driven) | Valid passes; invalid gives a field-specific message |
| FB-02 | U | Required field hidden by `showIf` | Not required, value dropped from output |
| FB-03 | U | Same field visible and empty | `Required` error on that path |
| FB-04 | U | Unknown key in answers | Rejected (`strict`) |
| FB-05 | I | Publish v2 after v1 has 3 submissions | v1 ARCHIVED, v2 PUBLISHED; old submissions render with v1 labels |
| FB-06 | I | Try to edit a field of a published version via SQL | Trigger error |
| FB-07 | I | Field marked sensitive (NID) | Value only in `answers_enc`; absent from `answers`, logs and CSV export |
| FB-08 | I | Remove a system field from a draft | 409 `INVALID_STATE` |
| FB-09 | I | Re-add key `expected_salary` with a different type | Publish blocked with explanation |
| FB-10 | U+E | Same fixture set run through `compileForm` in the web (Vitest jsdom) and the API | Identical pass/fail results |
| FB-11 | I | Staff edits a submission | `revision` 2; audit has before/after with sensitive values masked |

## Notifications and templates

| ID | Level | Case | Expected |
|---|---|---|---|
| NT-01 | J | Outbox row relayed twice | Exactly one notification per recipient/channel (`dedupe_key`) |
| NT-02 | J | Rule for WhatsApp disabled | Email sent; WhatsApp notification SKIPPED with reason |
| NT-03 | J | Candidate without WhatsApp consent | WhatsApp SKIPPED (`no_consent`) |
| NT-04 | U | Event with fixed 600-min delay fires at 14:00 | `sendAt` = 00:00 → moved to 09:00 next day (quiet hours) |
| NT-05 | U | Random window 1,200–2,880 min, 10,000 samples | All within window (after quiet-hour shift), never before min |
| NT-06 | I | Publish a template using `{{candidate.salary}}` not in the event schema | 400 `VALIDATION_FAILED` naming the variable |
| NT-07 | I | Template for (offer.sent, EMAIL, en, Engineering, backend_engineer) and a generic one | Engineering backend candidate gets the specific; others get the generic |
| NT-08 | J | Gmail returns 503 twice, then 200 | SENT after 3 attempts; 3 attempt rows |
| NT-09 | J | Gmail returns 400 invalid recipient | FAILED immediately; one admin alert |
| NT-10 | I | Variable value contains `<script>` | Escaped in output |
| NT-11 | E | Staging environment, any email | Delivered to `MAIL_REDIRECT_TO`, never to the real address |

## Reminders and scheduled actions

| ID | Level | Case | Expected |
|---|---|---|---|
| RM-01 | J | User has 4 active reminders; digest runs | One message per enabled channel listing 4 items; `remind_count` +1 each |
| RM-02 | J | Digest triggered twice on the same day | Second run sends nothing |
| RM-03 | J | Digest on a configured weekend day or holiday | Nothing sent |
| RM-04 | J | Reminder ignored 3 working days | One `reminder.escalated` to HR; not repeated on day 4 |
| RM-05 | I | Service opens the same reminder twice | One ACTIVE row |
| SA-01 | J | Action scheduled for +10 h; clock advanced | Executes once; status DONE; event emitted |
| SA-02 | J | Action held before run time, clock advanced | Not executed; resume → runs |
| SA-03 | J | Action cancelled with reason | Not executed; audit row |
| SA-04 | J | Redis flushed after scheduling (simulate loss) | Reconciler re-enqueues; executes once |
| SA-05 | J | Worker killed while RUNNING | After 15 min the row returns to ENQUEUED and runs; business effect happens once |
| SA-06 | U | Bank send day 10 falls on Saturday (weekend Fri+Sat) | Previous working day Thursday 8th |
| SA-07 | U | Day 10 Thursday is a holiday, 9 Wed working | Wednesday 9th |

## Audit, files, security

| ID | Level | Case | Expected |
|---|---|---|---|
| SE-01 | I | `UPDATE audit_logs` as the app role | Error (trigger + grants) |
| SE-02 | I | Upload a `.exe` renamed `.pdf` | 400 (magic-byte check) |
| SE-03 | I | Download link used after 5 min, or by another user | 410 / 404 |
| SE-04 | U | Encrypt → decrypt bank number with key rotation (old kid still readable) | Round trip OK; new writes use the active kid |
| SE-05 | I | Log output for a login request | No password, cookie or token in logs |
| SE-06 | I | Idempotency-Key reused with a different body | 409; same body → first response replayed |

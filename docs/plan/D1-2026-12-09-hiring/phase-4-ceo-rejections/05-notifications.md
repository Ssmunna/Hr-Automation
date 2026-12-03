# D1 · P4 · 05 Notifications, Reminders, Scheduled Actions

## 1. Events

| Event | Audience → channels | Trigger | Variables (besides globals) | Timing |
|---|---|---|---|---|
| `ceo.interview_choice_requested` | CEO (+ delegate) → E, A, T | routing SOME_LIKE (P3) | `candidate.fullName`, `circular.title`, `likes`, `expected`, `actionUrl` | now |
| `final_interview.invited` | CANDIDATE → E, W | ALL_LIKE or CEO take | `candidate.firstName`, `circular.title`, `booking.url`, `booking.expiresAt`, `location.name`, `location.address`, `location.mapUrl` | now |
| `ceo.decision_requested` | CEO (+ delegate) → E, A, T | final interview completed | `candidate.fullName`, `circular.title`, `interview.startsAt`, `actionUrl` | now |
| `selection.selected` | HR, CEO → E, A | CEO Select | `candidate.fullName`, `circular.title`, `decidedBy.name`, `onBehalfOf.name?`, `actionUrl` | now |
| `rejection.not_shortlisted` | CANDIDATE → E | `rejection.send` action | `candidate.firstName`, `circular.title`, `company.name` | ⏱ 20–48 h, outside quiet hours |
| `rejection.after_interview` | CANDIDATE → E | same | same | same |
| `rejection.ceo_declined_interview` | CANDIDATE → E | same | same | same |
| `rejection.after_ceo` | CANDIDATE → E | same | same | same |

- Rejection templates must **not** use internal variables. Their variable schema exposes only `candidate.firstName`, `circular.title` and the globals, so `rejectionReason` or reviewer names cannot be inserted even by mistake. The publish check enforces this.
- WhatsApp for rejections is off by default and stays off (Q16 lists email). The matrix can turn it on later once a Meta template exists.
- The candidate is **not** notified on Select in D1. The offer email arrives with D2's offer flow.

## 2. Reminders

| Kind | Opened | Recipients | Closed | Digest title |
|---|---|---|---|---|
| `ceo.choice` | SOME_LIKE | CEO + users with an active delegation including `selection.decide` | CEO choice made | "Decide on a final interview: {{candidate}} ({{circular}})" |
| `ceo.decide` | final interview completed | same | Select / Reject | "Final decision: {{candidate}} ({{circular}})" |

- **Escalation:** after 3 ignored working days HR receives `reminder.escalated` as an FYI. My Tasks for HR shows the item with the amber "Escalated to HR" badge (*My tasks HR.png*).
- **Delegation start/end** re-targets open CEO reminders: on `delegation.created` the delegate is added as a recipient of open `ceo.*` reminders for the delegated keys; on revoke or expiry those rows are closed for the delegate.

## 3. Scheduled actions

| Type | Created by | run_at | Processor | Holdable |
|---|---|---|---|---|
| `rejection.send` | `rejections.reject()` | `pickRunAt(now, 1200, 2880)` | re-check status + stage → emit `rejection.<stage>` | ✓ (Hold / Resume / Cancel email / Reopen) |
| `interview.complete` (FINAL) | booking (P3) | `ends_at` | FINAL → CEO_DECISION_PENDING + `ceo.decide` reminder | ✓ |

Idempotency keys: `rejection.send:<applicationId>:<stage>`. A reopened and later re-rejected application gets a new key suffix `:r<n>` (n = count of superseded rejections), so the old cancelled action never blocks the new one.

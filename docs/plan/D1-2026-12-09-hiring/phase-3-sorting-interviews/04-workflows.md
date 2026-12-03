# D1 · P3 · 04 Workflows: Sorting, Booking, Feedback, Routing

The application status edges used here are defined in [P2/04 §2](../phase-2-circular-intake/04-workflows.md). Every change goes through `applications.transition()`.

## 1. Shortlist batch

```mermaid
stateDiagram-v2
  [*] --> DRAFT: first mark on the circular (no editable batch)
  DRAFT --> SUBMITTED: submit (sorter / HR), ≥1 shortlist or not-shortlist item
  SUBMITTED --> APPROVED: approve (HR or CEO, first wins)
  SUBMITTED --> RETURNED: return (comment)
  RETURNED --> SUBMITTED: resubmit
  APPROVED --> [*]
```

| Step | Application effect | Reminders | Events |
|---|---|---|---|
| mark SHORTLIST / NOT_SHORTLIST | none yet (stays APPLIED); `editable_until` set on first mark | — | — |
| mark HOLD | → ON_HOLD (reason = note) | — | — |
| submit | SHORTLIST → SHORTLIST_PENDING | close sorter reminders if queue empty; open `shortlist.approve` (HR users + CEO) | `shortlist.submitted` |
| approve | SHORTLIST_PENDING → INTERVIEW_INVITED (+ invitation, token); NOT_SHORTLIST → REJECTED via `rejections.reject` | close `shortlist.approve` | `interview.invited` (each), `shortlist.approved` |
| return | SHORTLIST_PENDING → APPLIED | close `shortlist.approve` | `shortlist.returned` |

**First wins:** `approve` and `return` both run `updateMany({ where: { id, status: 'SUBMITTED' } })` first. `count = 0` → `INVALID_STATE` with `details.decidedBy` and `decidedAt`, so the UI can render *Shortlist approval already handled*. Items whose application has left SHORTLIST_PENDING since submission (held, withdrawn) are skipped and listed in the response.

## 2. Invitation

```mermaid
stateDiagram-v2
  [*] --> OPEN: shortlist approved (FIRST) / routing or CEO choice (FINAL) / HR re-invite
  OPEN --> BOOKED: book
  BOOKED --> OPEN: candidate or HR cancels the booking
  OPEN --> EXPIRED: expires_at passes (hourly job)
  OPEN --> REVOKED: application rejected / withdrawn / re-invited
  BOOKED --> REVOKED: application withdrawn
  BOOKED --> [*]: interview completed / no-show
```

Re-invite (after no-show or expiry) revokes the old invitation and token, then creates a new invitation and token. Earlier links show *Link expired or used*.

## 3. Interview and slot

```mermaid
stateDiagram-v2
  [*] --> BOOKED: book (slot OPEN→BOOKED)
  BOOKED --> COMPLETED: interview.complete action at ends_at
  BOOKED --> CANCELLED: cancel (candidate before cutoff / HR anytime) — slot → OPEN
  BOOKED --> RESCHEDULED: reschedule — slot → OPEN, new interview BOOKED
  BOOKED --> NO_SHOW: mark no-show after start
  COMPLETED --> NO_SHOW: mark no-show, only before routing ran
  COMPLETED --> [*]
```

Slot: `OPEN → BOOKED` (booking), `BOOKED → OPEN` (interview cancelled/rescheduled), `OPEN → CANCELLED` (owner cancels a free slot). A BOOKED slot cannot be cancelled directly.

### Booking sequence

```mermaid
sequenceDiagram
  participant C as Candidate
  participant A as API
  participant DB as Postgres
  participant Q as Worker
  C->>A: GET /public/book/:token
  A->>DB: token valid? invitation OPEN? → slots query
  A-->>C: slots by day
  C->>A: POST /public/book/:token {slotId}
  A->>DB: BEGIN
  A->>DB: SELECT invitation FOR UPDATE (OPEN, not expired)
  A->>DB: UPDATE slot SET BOOKED WHERE id AND status='OPEN' → 0 rows? ROLLBACK, 409
  A->>DB: INSERT interview + panel members
  A->>DB: invitation BOOKED · transition → INTERVIEW_BOOKED / FINAL_BOOKED
  A->>DB: scheduled_actions interview.complete (run_at = ends_at) · audit · outbox interview.booked
  A->>DB: COMMIT
  A-->>C: 201 confirmation
  Q->>Q: outbox → notifications (candidate email + .ics, panel email/in-app/Telegram + .ics)
```

### Completion, feedback and routing

```mermaid
sequenceDiagram
  participant S as Scheduler (interview.complete)
  participant DB as Postgres
  participant R as Reviewer
  participant A as API
  S->>DB: interview BOOKED → COMPLETED; app → INTERVIEWED; open feedback.submit reminders; outbox interview.feedback_requested
  R->>A: POST /interviews/:id/feedback {versionId, answers}
  A->>DB: BEGIN; SELECT interview FOR UPDATE
  A->>DB: insert submission + interview_feedback; close my reminder
  A->>DB: count expected / submitted / likes (non-excused)
  alt all submitted
    A->>DB: set routing_outcome; transition per table; side effects
  end
  A->>DB: COMMIT
```

## 4. Routing engine

`feedback/routing.js` is a pure function, unit-tested from the table in [02 §7](02-modules.md):

```js
// returns null while feedback is still missing
export function route({ expected, submitted, likes }) {
  if (expected === 0) return { outcome: null, blocked: true };    // all excused → HR adds a reviewer
  if (submitted < expected) return null;
  if (likes === expected) return { outcome: 'ALL_LIKE' };
  if (likes === 0) return { outcome: 'NONE_LIKE' };
  return { outcome: 'SOME_LIKE' };
}
```

| Outcome | Service call (same transaction) |
|---|---|
| ALL_LIKE | `transition(→ FINAL_INVITED)`; `invitations.create(app, 'FINAL')`; outbox `final_interview.invited` |
| SOME_LIKE | `transition(→ CEO_CHOICE_PENDING)`; `reminders.open('ceo.choice', app, ceoUsers)`; outbox `ceo.interview_choice_requested` |
| NONE_LIKE | `rejections.reject(app, 'AFTER_INTERVIEW', 'No reviewer liked')` |
| blocked | `reminders.open('routing.blocked', interview, hrUsers)` |

Routing re-runs after **excuse reviewer** and **reopen feedback**, with the same lock. It never runs twice because `routing_outcome` is checked under the lock.

## 5. No-show

```mermaid
sequenceDiagram
  participant H as Owner / HR
  participant A as API
  participant DB as Postgres
  H->>A: POST /interviews/:id/no-show
  A->>DB: BEGIN; lock interview; status BOOKED (after start) or COMPLETED (routing not run)
  A->>DB: interview → NO_SHOW; cancel interview.complete if pending; close feedback.submit reminders
  A->>DB: transition → ON_HOLD (reason "No-show on <date>"); reminder noshow.decide → HR; outbox interview.no_show
  A->>DB: COMMIT
  Note over H,A: HR later: POST /applications/:id/reinvite (→ INTERVIEW_INVITED, new invitation) or /reject (stage AFTER_INTERVIEW)
```

For a FINAL-round no-show, re-invite creates a FINAL invitation and the application goes back to FINAL_INVITED. ON_HOLD → FINAL_INVITED is added to `EDGES` for this case.

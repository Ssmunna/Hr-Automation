# D1 · P4 · 04 Workflows: CEO Decisions, Rejections

Application edges: [P2/04 §2](../phase-2-circular-intake/04-workflows.md). Invitation, interview and booking machines: [P3/04](../phase-3-sorting-interviews/04-workflows.md).

## 1. Selection path

```mermaid
flowchart LR
  R{Routing after first interview} -->|ALL_LIKE| FI[FINAL_INVITED]
  R -->|SOME_LIKE| CC[CEO_CHOICE_PENDING]
  R -->|NONE_LIKE| RJ1[REJECTED · AFTER_INTERVIEW]
  CC -->|Take the final interview| FI
  CC -->|Reject + note| RJ2[REJECTED · CEO_DECLINED_INTERVIEW]
  FI -->|candidate books CEO slot| FB[FINAL_BOOKED]
  FB -->|cancel before cutoff| FI
  FB -->|slot end| CD[CEO_DECISION_PENDING]
  FB -->|no-show| OH[ON_HOLD]
  CD -->|Select| SEL[SELECTED]
  CD -->|Reject + note| RJ3[REJECTED · AFTER_CEO]
```

## 2. CEO decision transaction

```js
// selections.service.js (shape)
export async function decide(ctx, applicationId, { kind, outcome, note }, idempotencyKey) {
  return withIdempotency(ctx, idempotencyKey, () => prisma.$transaction(async (tx) => {
    const app = await tx.application.findUniqueOrThrow({ where: { id: applicationId } });
    const expected = kind === 'INTERVIEW_CHOICE' ? 'CEO_CHOICE_PENDING' : 'CEO_DECISION_PENDING';
    if (app.status !== expected) throw AppError.invalidState(`Application is ${app.status}`);

    await tx.ceoDecision.create({ data: {                         // ux_ceo_decisions_live guards double clicks
      applicationId, kind, outcome, note, decidedById: ctx.userId, onBehalfOfUserId: ctx.onBehalfOf ?? null,
    } });
    await reminders.close(tx, { kind: kind === 'INTERVIEW_CHOICE' ? 'ceo.choice' : 'ceo.decide', entity: ['Application', applicationId] });

    if (outcome === 'TAKE_INTERVIEW') {
      await transition(tx, ctx, applicationId, 'FINAL_INVITED');
      await invitations.create(tx, ctx, applicationId, 'FINAL');   // emits final_interview.invited
    } else if (outcome === 'SELECT') {
      await transition(tx, ctx, applicationId, 'SELECTED');
      await outbox(tx, 'selection.selected', ['Application', applicationId]);
    } else {
      const stage = kind === 'INTERVIEW_CHOICE' ? 'CEO_DECLINED_INTERVIEW' : 'AFTER_CEO';
      await rejections.reject(tx, ctx, app, stage, note);
    }
  }));
}
```

The unique violation on `ux_ceo_decisions_live` (`P2002`) maps to `INVALID_STATE` with the existing decision's decider and time.

## 3. Rejection email lifecycle

```mermaid
stateDiagram-v2
  [*] --> NoEmail: stage event or rule turned off
  [*] --> Scheduled: reject() → scheduled_actions PENDING/ENQUEUED (run_at = pickRunAt)
  Scheduled --> Held: HR hold (reason)
  Held --> Scheduled: HR resume
  Scheduled --> Sent: run_at reached → rejection.<stage> email SENT
  Scheduled --> Cancelled: HR cancel email (reason)
  Held --> Cancelled
  Scheduled --> Reopened: HR reopen (application → ON_HOLD)
  Held --> Reopened
  Sent --> [*]
```

| Application screen shows | Condition |
|---|---|
| Rejected · "email scheduled 10 Dec, 9:00 AM" + Hold · Cancel email · Reopen | action PENDING/ENQUEUED |
| Rejected · "email on hold (reason)" + Resume · Cancel email · Reopen | action ON_HOLD |
| Rejected · "email sent 10 Dec, 9:02 AM" | notification SENT |
| Rejected · "no email (turned off)" / "email cancelled" + Reopen | no action / action CANCELLED |

## 4. `pickRunAt`: random time inside the window and outside quiet hours

```js
// lib/time.js
// Returns an instant uniformly distributed over the allowed minutes of
// [from + minMin, from + maxMin], where allowed = not inside the daily quiet
// window (Asia/Dhaka). With minMin === maxMin the fixed time is used and, if
// it falls in quiet hours, moved to the next quiet_end.
export function pickRunAt(from, minMin, maxMin, { quietStart = '21:00', quietEnd = '09:00', rnd = crypto.randomInt } = {}) {
  const start = addMinutes(from, minMin);
  if (minMin === maxMin) return inQuiet(start, quietStart, quietEnd) ? nextQuietEnd(start, quietEnd) : start;
  const end = addMinutes(from, maxMin);
  const allowed = allowedIntervals(start, end, quietStart, quietEnd);  // [[a,b), …] in UTC, quiet windows cut out
  const total = allowed.reduce((n, [a, b]) => n + minutesBetween(a, b), 0);
  if (total === 0) return nextQuietEnd(end, quietEnd);                  // only possible with tiny windows
  let k = rnd(total);
  for (const [a, b] of allowed) {
    const len = minutesBetween(a, b);
    if (k < len) return addMinutes(a, k);
    k -= len;
  }
}
```

Unit tests (U, with fixed `rnd`):

| From (Dhaka) | Window | rnd | Expected |
|---|---|---|---|
| Mon 7 Dec 14:00 | 20–48 h | 0 | Tue 8 Dec 10:00 (window start; not quiet) |
| Mon 7 Dec 23:00 | 20–48 h | 0 | Tue 8 Dec 19:00 (start) |
| Mon 7 Dec 14:00 | 20–48 h | last allowed minute | Wed 9 Dec 14:00 (end) minus 1 minute, never in 21:00–09:00 |
| any | 20–48 h | 10,000 random draws | every result in window and outside quiet hours; the per-hour histogram has no spike at 09:00 |
| Mon 7 Dec 22:30 | fixed 600 min (offer, D2) | — | Tue 8 Dec 08:30 is quiet → Tue 8 Dec 09:00 |

## 5. Reopen

```mermaid
sequenceDiagram
  participant H as HR
  participant A as API
  participant DB as Postgres
  H->>A: POST /applications/:id/reopen {reason}
  A->>DB: BEGIN; lock application; status REJECTED?
  A->>DB: rejection notification SENT? → yes: ROLLBACK, INVALID_STATE "already told"
  A->>DB: cancel rejection action (reason "Reopened")
  A->>DB: transition REJECTED → ON_HOLD (reason "Reopened: …"); clear rejection fields
  A->>DB: ceo_decisions SET superseded_at = now() WHERE application AND superseded_at IS NULL
  A->>DB: audit; COMMIT
  Note over H: Next: Release hold (→ APPLIED) or Re-invite (first/final round)
```

If the rejection email is mid-send when HR reopens (action RUNNING), the reopen waits for the action's row lock. If the email then turns out to be SENT, the reopen is refused.

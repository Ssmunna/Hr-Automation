# D1 · P2 · 04 Workflows: Circular, Application, Lead

This file holds the **full application state machine** for all of D1, because `applications.service.transition()` is built in H-06 and every later card calls it. Phases 3 and 4 add the interview, invitation, routing and CEO details in their own `04-workflows.md`.

## 1. Circular

```mermaid
stateDiagram-v2
  [*] --> DRAFT: create (supervisor of dept / HR)
  DRAFT --> PENDING_APPROVAL: submit
  RETURNED --> PENDING_APPROVAL: resubmit
  PENDING_APPROVAL --> RETURNED: HR return (comment)
  PENDING_APPROVAL --> PUBLISHED: HR approve (may edit first)
  PUBLISHED --> CLOSED: close (HR / dept supervisor) or deadline job
  CLOSED --> PUBLISHED: HR extends deadline (reason)
  DRAFT --> [*]: delete (creator, never submitted)
```

| Transition | Who | Side effects (same transaction) |
|---|---|---|
| create | `circular.create` (D-scoped) | code + slug; empty circular-form submission; audit |
| submit / resubmit | creator, HR | `submitted_at`; reminders `circular.approve` → each HR user; outbox `circular.submitted` |
| return | `circular.approve` | `return_comment`; close the `circular.approve` reminders; outbox `circular.returned` → creator |
| approve | `circular.approve` | `PUBLISHED`, `published_at`, `approved_by_id`; close reminders; outbox `circular.published` → creator + supervisors of the department |
| close | `circular.close` (HR all; supervisor D) or SYSTEM | `closed_at`, `closed_by_id`; if unsorted applications exist and sorters are assigned → outbox `sorting.requested` |
| reopen | HR | new deadline ≥ tomorrow; reason in audit; `closed_at = null` |

Deadline job `circulars.close_expired`: daily 00:05 Asia/Dhaka, `UPDATE … WHERE status='PUBLISHED' AND deadline < today_dhaka` one row at a time through `close()` so side effects run.

## 2. Application: full D1 state machine

```mermaid
stateDiagram-v2
  [*] --> APPLIED: submit (web form / email lead)
  APPLIED --> ON_HOLD: hold (reason) · sorter marks HOLD
  ON_HOLD --> APPLIED: release hold
  APPLIED --> SHORTLIST_PENDING: shortlist submitted with SHORTLIST
  SHORTLIST_PENDING --> APPLIED: batch returned · hold
  SHORTLIST_PENDING --> INTERVIEW_INVITED: shortlist approved (P3)
  APPLIED --> REJECTED: shortlist approved with NOT_SHORTLIST (P3)
  INTERVIEW_INVITED --> INTERVIEW_BOOKED: candidate/HR books (P3)
  INTERVIEW_BOOKED --> INTERVIEW_INVITED: candidate/HR cancels booking
  INTERVIEW_BOOKED --> INTERVIEWED: slot end (P3)
  INTERVIEW_BOOKED --> ON_HOLD: no-show (P3)
  INTERVIEWED --> FINAL_INVITED: routing ALL_LIKE (P3)
  INTERVIEWED --> CEO_CHOICE_PENDING: routing SOME_LIKE (P3)
  INTERVIEWED --> REJECTED: routing NONE_LIKE (P3)
  CEO_CHOICE_PENDING --> FINAL_INVITED: CEO take interview (P4)
  CEO_CHOICE_PENDING --> REJECTED: CEO reject (P4)
  FINAL_INVITED --> FINAL_BOOKED: books CEO slot (P4)
  FINAL_BOOKED --> FINAL_INVITED: cancels booking
  FINAL_BOOKED --> CEO_DECISION_PENDING: slot end (P4)
  FINAL_BOOKED --> ON_HOLD: no-show
  CEO_DECISION_PENDING --> SELECTED: CEO select (P4)
  CEO_DECISION_PENDING --> REJECTED: CEO reject (P4)
  REJECTED --> ON_HOLD: HR reopen before the email is sent (P4)
  ON_HOLD --> INTERVIEW_INVITED: HR re-invite (after first-round no-show)
  ON_HOLD --> FINAL_INVITED: HR re-invite (after final no-show)
  ON_HOLD --> REJECTED: HR reject (after no-show, stage AFTER_INTERVIEW)
  APPLIED --> WITHDRAWN: HR withdraw (reason)
  INTERVIEW_INVITED --> WITHDRAWN
  INTERVIEW_BOOKED --> WITHDRAWN
  FINAL_INVITED --> WITHDRAWN
  FINAL_BOOKED --> WITHDRAWN
  SELECTED --> [*]
```

`transition()` keeps the allowed edges in one table (`applications/transitions.js`). Any edge not listed throws `INVALID_STATE`:

```js
// applications/transitions.js (shape)
export const EDGES = {
  APPLIED:              ['ON_HOLD', 'SHORTLIST_PENDING', 'REJECTED', 'WITHDRAWN'],
  ON_HOLD:              ['APPLIED', 'INTERVIEW_INVITED', 'FINAL_INVITED', 'REJECTED', 'WITHDRAWN'],
  SHORTLIST_PENDING:    ['APPLIED', 'ON_HOLD', 'INTERVIEW_INVITED'],
  INTERVIEW_INVITED:    ['INTERVIEW_BOOKED', 'WITHDRAWN', 'REJECTED'],
  INTERVIEW_BOOKED:     ['INTERVIEW_INVITED', 'INTERVIEWED', 'ON_HOLD', 'WITHDRAWN'],
  INTERVIEWED:          ['FINAL_INVITED', 'CEO_CHOICE_PENDING', 'REJECTED'],
  CEO_CHOICE_PENDING:   ['FINAL_INVITED', 'REJECTED'],
  FINAL_INVITED:        ['FINAL_BOOKED', 'WITHDRAWN'],
  FINAL_BOOKED:         ['FINAL_INVITED', 'CEO_DECISION_PENDING', 'ON_HOLD', 'WITHDRAWN'],
  CEO_DECISION_PENDING: ['SELECTED', 'REJECTED'],
  REJECTED:             ['ON_HOLD'],          // reopen only, guarded in rejections.service
  SELECTED:             [],                   // D2 adds offer statuses on the offer, not here
  WITHDRAWN:            [],
};

export async function transition(tx, ctx, applicationId, to, { from, reason, meta } = {}) {
  const app = await tx.application.findUniqueOrThrow({ where: { id: applicationId } });
  if (from && !from.includes(app.status)) throw AppError.invalidState(`Application is ${app.status}`);
  if (!EDGES[app.status].includes(to)) throw AppError.invalidState(`${app.status} → ${to} not allowed`);
  const res = await tx.application.updateMany({
    where: { id: app.id, status: app.status, version: app.version },
    data: { status: to, statusChangedAt: new Date(), version: { increment: 1 } },
  });
  if (res.count === 0) throw AppError.conflict('Application changed, reload');
  await tx.applicationStatusHistory.create({ data: {
    applicationId: app.id, fromStatus: app.status, toStatus: to,
    actorType: ctx.actorType, actorUserId: ctx.userId ?? null, onBehalfOfUserId: ctx.onBehalfOf ?? null,
    reason: reason ?? null, meta: meta ?? undefined,
  } });
  await audit(tx, ctx, { action: 'application.status', entity: ['Application', app.id], before: { status: app.status }, after: { status: to }, reason });
  return { ...app, status: to };
}
```

Callers add their own side effects (reminders, invitations, scheduled rejections, outbox) in the same transaction.

**Who may call which transition**

| Edge | Actor | Card |
|---|---|---|
| submit → APPLIED | candidate (token/public) | H-04, H-05 |
| hold / release | HR; supervisor (D) | H-06 |
| sorter HOLD | assigned sorter, HR | H-08 |
| → SHORTLIST_PENDING / back to APPLIED | shortlist submit / return | H-08, H-09 |
| → INTERVIEW_INVITED / REJECTED (not shortlisted) | shortlist approve (HR or CEO) | H-09 |
| booking edges | candidate token; HR (`interview.reschedule`) | H-11 |
| → INTERVIEWED / CEO_DECISION_PENDING | SYSTEM (`interview.complete` action) | H-11, H-16 |
| routing edges | SYSTEM (after last feedback) | H-12 |
| CEO edges | CEO or delegate (`selection.decide`) | H-14, H-16 |
| reopen | HR (`application.reject`) | H-17 |
| withdraw | HR | H-06 |

## 3. Application submit (web form)

```mermaid
sequenceDiagram
  participant C as Candidate
  participant W as Web (/apply/:slug)
  participant A as API
  participant DB as Postgres
  C->>W: open
  W->>A: GET /public/circulars/:slug/application-form
  A-->>W: snapshot + uploadToken (30 min)
  C->>W: fill, attach CV
  W->>A: POST /public/files (uploadToken) → fileId
  W->>A: POST /public/circulars/:slug/applications {versionId, answers, consent}
  A->>A: compileForm(snapshot).parse · deadline + PUBLISHED check · file checks
  A->>DB: BEGIN upsert candidate · submission (split sensitive) · application APPLIED · history · consent · status token · link open lead · audit · outbox application.received COMMIT
  A-->>W: 201 {statusUrl}
  W-->>C: "Application submitted" page
  Note over A: outbox → notifications: email (and WhatsApp when enabled + consent)
```

Duplicate: the unique `(circular_id, candidate_id)` violation is caught → `409 CONFLICT` + `reason: ALREADY_APPLIED` + outbox `application.status_link_resent` (email with the existing status link).

## 4. Lead

```mermaid
stateDiagram-v2
  [*] --> NEW: gmail.poll stores message
  NEW --> AUTO_REPLIED: auto-reply sent (not a portal / loop sender)
  NEW --> AUTO_REPLIED: HR "Send apply link to …"
  AUTO_REPLIED --> CONVERTED: application submitted via token / matching email
  NEW --> CONVERTED: matching web application
  NEW --> IGNORED: HR ignore (reason)
  AUTO_REPLIED --> IGNORED: HR ignore (reason)
```

```mermaid
sequenceDiagram
  participant Q as worker gmail.poll
  participant G as Gmail API (jobs@)
  participant DB as Postgres
  participant M as MinIO
  Q->>G: messages.list (in:inbox -label:saf-imported newer_than:7d)
  loop each message (max 50)
    Q->>DB: lead exists by gmail_message_id? → skip
    Q->>G: messages.get (full) + attachments
    Q->>M: put attachments (type by magic bytes)
    Q->>DB: BEGIN lead · files · lead_attachments · circular guess · candidate match · (token + outbox lead.received unless skipped) COMMIT
    Q->>G: modify labels +saf-imported
  end
  Q->>DB: integration_sync_runs (counts, errors)
```

If labelling fails after commit, the next poll sees the message again and skips it by `gmail_message_id`. Nothing is duplicated.

## 5. Candidate edit window

`editable_until` is set to `now()` by the first sorting mark (H-08). While it is null and the status is APPLIED, the status page offers "Edit my application": a new revision of the same submission, validated against its own version, with before/after in the audit (sensitive values masked).

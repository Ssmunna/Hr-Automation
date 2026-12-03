# D1 · P4 · 06 API: CEO Decision & Rejections

Conventions: [P1/04 §4](../phase-1-foundation/04-backend-structure.md). `selection.decide` is held by the CEO and by delegates during an active delegation (requests from a delegate set `onBehalfOf` = CEO automatically).

## 1. Decisions

| Method · path | Permission | Body / query | Returns | Errors |
|---|---|---|---|---|
| `GET /decisions` | `selection.decide` · HR (read) | `kind=choice\|final` | waiting applications with verdict summary and waiting time | — |
| `GET /decisions/:applicationId` | `selection.decide` · HR (read) | — | candidate, CV link, first-round feedback cards, final interview, existing decisions, allowed actions | `NOT_FOUND` |
| `POST /decisions/:applicationId/choice` | `selection.decide` | `{ outcome: 'TAKE_INTERVIEW' \| 'REJECT', note? }` + Idempotency-Key | `{ decision, application }` | `VALIDATION_FAILED` (note for REJECT), `INVALID_STATE` (not CEO_CHOICE_PENDING / already decided + `decidedBy`, `decidedAt`) |
| `POST /decisions/:applicationId/final` | `selection.decide` | `{ outcome: 'SELECT' \| 'REJECT', note? }` + Idempotency-Key | `{ decision, application }` | same |
| `GET /circulars/:id/final-invitations` | HR, CEO | — | final invitations with status, emailed at, valid until, and the CEO's open FINAL slots | — |

## 2. Rejections

| Method · path | Permission | Body | Returns | Errors |
|---|---|---|---|---|
| `POST /applications/:id/reject` | HR (`application.reject`) | `{ stage: 'AFTER_INTERVIEW', reason }`. HR's manual reject is allowed only from ON_HOLD (no-show) or INTERVIEW_INVITED (expired invitation) | application | `INVALID_STATE` |
| `GET /applications/:id/rejection` | `application.view` (HR, CEO) | — | `{ stage, reason, rejectedAt, email: { state: 'SCHEDULED'\|'ON_HOLD'\|'SENT'\|'CANCELLED'\|'OFF', runAt, sentAt, holdReason } }` | — |
| `POST /applications/:id/rejection/hold` | HR | `{ reason }` | rejection info | `INVALID_STATE` |
| `POST /applications/:id/rejection/resume` | HR | — | rejection info | `INVALID_STATE` |
| `POST /applications/:id/rejection/cancel-email` | HR | `{ reason }` | rejection info | `INVALID_STATE` (sent) |
| `POST /applications/:id/reopen` | HR | `{ reason }` | application (ON_HOLD) | `INVALID_STATE` ("The candidate has already been told") |

These four hold/resume/cancel/reopen routes are thin wrappers over `scheduler.service` ([P1/09](../phase-1-foundation/09-queues-scheduler.md)) plus the application checks. The generic `/scheduled-actions/:id/hold|resume|cancel|run-now` routes (P5 screen) reach the same service and run the same checks for `rejection.send`. **Run now** on a rejection is refused during quiet hours.

## 3. Shared Zod (excerpt)

```js
// packages/schemas/src/hiring/selection.js
export const ChoiceBody = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('TAKE_INTERVIEW'), note: z.string().trim().max(2000).optional() }),
  z.object({ outcome: z.literal('REJECT'), note: z.string().trim().min(5).max(2000) }),
]);
export const FinalBody = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('SELECT'), note: z.string().trim().max(2000).optional() }),
  z.object({ outcome: z.literal('REJECT'), note: z.string().trim().min(5).max(2000) }),
]);
```

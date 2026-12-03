# D1 · P3 · 06 API: Sorting & Interviews

Conventions: [P1/04 §4](../phase-1-foundation/04-backend-structure.md). A = assignment-scoped, D = department-scoped. Critical POSTs accept `Idempotency-Key`.

## 1. Assignments

| Method · path | Permission | Body | Returns | Errors |
|---|---|---|---|---|
| `GET /circulars/:id/assignments` | `circular.view` (D) | — | active assignments by role + `eligible` users per role | — |
| `POST /circulars/:id/assignments` | `circular.assign` (HR, supervisor D) | `{ userId, role }` | assignment | `VALIDATION_FAILED` (not eligible / tech reviewer on non-tech), `CONFLICT` (already assigned) |
| `DELETE /circulars/:id/assignments/:assignmentId` | `circular.assign` | — | 204 | `INVALID_STATE` (owns booked future interview) |

## 2. Sorting and shortlists

| Method · path | Permission | Body / query | Returns | Errors |
|---|---|---|---|---|
| `GET /circulars/:id/sorting` | `application.sort` (A) · HR | `page` | queue (APPLIED, not marked in editable batch) + editable batch items + counts | `NOT_FOUND` (not assigned) |
| `PUT /circulars/:id/sorting/:applicationId` | `application.sort` (A) · HR | `{ decision, note? }` | item + application status | `VALIDATION_FAILED` (note), `INVALID_STATE` (application not APPLIED) |
| `DELETE /circulars/:id/sorting/:applicationId` | same | — | 204 (un-mark in editable batch) | `INVALID_STATE` |
| `POST /circulars/:id/shortlists/submit` | `application.sort` (A) · HR | — | shortlist (SUBMITTED) + counts | `INVALID_STATE` (empty batch) |
| `GET /shortlists/:id` | `shortlist.approve` · sorters (A) | — | batch + items with application summary + warnings (no interviewer, slot shortage) | — |
| `GET /circulars/:id/shortlists` | `application.view` (D/A) | — | batches with status and decider | — |
| `POST /shortlists/:id/approve` | `shortlist.approve` (HR, CEO, delegate) | `{ version }` | `{ shortlist, invited[], rejected[], skipped[] }` | `INVALID_STATE` (+ `decidedBy`, `decidedAt` if already handled; or no interviewer) |
| `POST /shortlists/:id/return` | `shortlist.approve` | `{ comment }` | shortlist | `INVALID_STATE` |

## 3. Slots

| Method · path | Permission | Body / query | Returns | Errors |
|---|---|---|---|---|
| `GET /slots` | `slot.manage_own` (own) · HR (`ownerId`) | `from, to, ownerId?` | slots with booking summary | — |
| `POST /slots` | `slot.manage_own` · HR for others | `{ ownerId?, date, startTime, durationMin, round, mode, officeLocationId?, meetingUrl?, circularId?, repeatWeeks? }` | created slots | `CONFLICT` + `reason: SLOT_OVERLAP` + clashing slot, `VALIDATION_FAILED`, `FORBIDDEN` (FINAL round by non-CEO) |
| `POST /slots/:id/cancel` | owner · HR | `{ series?: "this" \| "following" }` | cancelled ids | `INVALID_STATE` (booked) |

## 4. Interviews (staff)

| Method · path | Permission | Body / query | Returns |
|---|---|---|---|
| `GET /interviews` | `interview.view` (own panel) · HR/CEO all · supervisor D | `tab=upcoming\|needs-feedback\|past, circularId, round, page` | rows with panel avatars and feedback progress |
| `GET /interviews/:id` | panel member · HR · CEO · supervisor D | — | interview + candidate summary + panel with feedback status + allowed actions |
| `POST /interviews/:id/panel` | HR · supervisor D | `{ userId }` (must be assigned INTERVIEWER) | panel |
| `POST /interviews/:id/panel/:userId/excuse` | HR | `{ reason }` | panel + routing result if it ran |
| `POST /interviews/:id/reschedule` | `interview.reschedule` | `{ slotId, reason }` | new interview |
| `POST /interviews/:id/cancel` | `interview.reschedule` | `{ reason }` | interview |
| `POST /interviews/:id/no-show` | slot owner · HR | — | interview + application |
| `POST /applications/:id/reinvite` | HR | `{ round, reason }` | invitation |
| `POST /applications/:id/book-for-candidate` | HR | `{ slotId }` | interview (books on the open invitation) |

## 5. Feedback

| Method · path | Permission | Body | Returns | Errors |
|---|---|---|---|---|
| `GET /interviews/:id/feedback/form` | panel member (not excused) | — | form snapshot (feedback or tech review by role) | `INVALID_STATE` (before start / already submitted) |
| `POST /interviews/:id/feedback` | panel member | `{ versionId, answers }` | feedback + `routing` (outcome or null) | `VALIDATION_FAILED`, `CONFLICT` (already submitted), `INVALID_STATE` |
| `GET /interviews/:id/feedback` | HR, CEO, supervisor D; panel member after own submit | — | feedback cards | `FORBIDDEN` (member before own submit) |
| `POST /interviews/:id/feedback/:reviewerId/reopen` | HR | `{ reason }` | 204 | `INVALID_STATE` (routing ran) |

## 6. Public booking (`/api/v1/public`, token-scoped, rate-limited)

| Method · path | Body | Returns | Errors |
|---|---|---|---|
| `GET /public/book/:token` | — | `{ candidateName, circularTitle, round, expiresAt, booking? , slots: [{ id, startsAt, endsAt, mode, locationName }] }` | `TOKEN_INVALID` (expired/revoked) |
| `POST /public/book/:token` | `{ slotId }` | 201 `{ interview: { startsAt, endsAt, mode, location, meetingUrl }, icsUrl, manageUrl }` | `CONFLICT` + `reason: SLOT_TAKEN` + fresh `slots`, `INVALID_STATE` (already booked) |
| `GET /public/book/:token/manage` | — | current booking + `canChange` (before cutoff) + slots | `TOKEN_INVALID` |
| `POST /public/book/:token/reschedule` | `{ slotId }` | new booking | `INVALID_STATE` (past cutoff), `CONFLICT` |
| `POST /public/book/:token/cancel` | `{ reason? }` | 200 | `INVALID_STATE` (past cutoff) |
| `GET /public/book/:token/ics` | — | `text/calendar` | — |

## 7. Shared Zod (excerpt)

```js
// packages/schemas/src/hiring/interviews.js
export const CreateSlots = z.object({
  ownerId: z.uuid().optional(),
  date: z.iso.date(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMin: z.coerce.number().int(),          // checked against settings.hiring.slot_durations in the service
  round: z.enum(['FIRST', 'FINAL']).default('FIRST'),
  mode: z.enum(['ON_SITE', 'ONLINE']),
  officeLocationId: z.number().int().optional(),
  meetingUrl: z.url({ protocol: /^https$/ }).optional(),
  circularId: z.uuid().optional(),
  repeatWeeks: z.number().int().min(0).max(8).default(0),
}).refine((v) => (v.mode === 'ON_SITE' ? v.officeLocationId : v.meetingUrl), {
  message: 'On-site needs a location, online needs a meeting link', path: ['mode'],
});

export const SortMark = z.object({
  decision: z.enum(['SHORTLIST', 'NOT_SHORTLIST', 'HOLD']),
  note: z.string().trim().max(1000).optional(),
}).refine((v) => v.decision === 'SHORTLIST' || (v.note && v.note.length >= 5), {
  message: 'A note of at least 5 characters is required', path: ['note'],
});
```

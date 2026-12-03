# D1 · P3 · 05 Notifications, Reminders, Jobs

Engine: [P1/08](../phase-1-foundation/08-notifications-templates.md). Templates are seeded with developer wording; HR's wording replaces it in H-25. Email PNGs: *3 Interview invitation*, *Mobile view interview invitation*, *4 Booking confirmation*, *5 Interview reminder (24 h before)*, *9 Staff notification shortlist ready*.

## 1. Events

| Event | Audience → channels | Trigger | Variables (besides globals) |
|---|---|---|---|
| `shortlist.submitted` | HR, CEO → E, A, T | submit | `circular.title`, `counts.shortlisted`, `counts.notShortlisted`, `submittedBy.name`, `actionUrl` |
| `shortlist.approved` | ASSIGNED_SORTERS → A | approve | `circular.title`, `decidedBy.name`, `counts.*` |
| `shortlist.returned` | ASSIGNED_SORTERS → E, A, T | return | `circular.title`, `returnComment`, `actionUrl` |
| `slots.needed` | ASSIGNED_INTERVIEWERS → E, A, T · HR → A | approve with few slots / candidate sees none | `circular.title`, `waitingCount`, `actionUrl` (`/app/availability`) |
| `interview.invited` | CANDIDATE → E, W | shortlist approved / re-invite | `candidate.firstName`, `circular.title`, `booking.url`, `booking.expiresAt`, `contact.phone` |
| `interview.booking_reminder` | CANDIDATE → E, W | 48 h, not booked | same as invited |
| `interview.booked` | CANDIDATE → E (+ .ics), W · PANEL → E (+ .ics), A, T | booking | `candidate.fullName`, `circular.title`, `interview.startsAt`, `interview.endsAt`, `interview.mode`, `location.name`, `location.address`, `location.mapUrl`, `interview.meetingUrl`, `manage.url` (candidate only), `actionUrl` (panel) |
| `interview.rescheduled` | CANDIDATE → E (+ .ics), W · PANEL → E (+ .ics), A, T | reschedule | booked variables + `previous.startsAt` |
| `interview.cancelled` | CANDIDATE → E (only when HR cancelled) · PANEL → E (.ics CANCEL), A, T | cancel | `interview.startsAt`, `cancelledBy`, `reason` (panel only) |
| `interview.upcoming` | CANDIDATE → E, W · PANEL → A, T | 24 h before | booked variables |
| `interview.feedback_requested` | PANEL member → E, A, T | completion | `candidate.fullName`, `circular.title`, `interview.startsAt`, `actionUrl` |
| `interview.no_show` | HR, slot owner → A | no-show | `candidate.fullName`, `circular.title`, `interview.startsAt`, `actionUrl` |
| `routing.result` | HR, dept SUPERVISOR → A | routing | `candidate.fullName`, `circular.title`, `outcome`, `likes`, `expected`, `actionUrl` |
| `final_interview.invited` | CANDIDATE → E, W | ALL_LIKE (and CEO take, P4) | `candidate.firstName`, `circular.title`, `booking.url`, `booking.expiresAt`, `location.*` |
| `ceo.interview_choice_requested` | CEO → E, A, T | SOME_LIKE | `candidate.fullName`, `circular.title`, `likes`, `expected`, `actionUrl` |

**Wording rule (Q19):** no candidate message sent before the CEO's Select may say "selected". The final-round invitation says "invited to the final interview". The template publish check rejects the words "selected" and "congratulations" in templates of events before `selection.*`. This is a simple word list in `events.js` (`forbiddenWords`), checked on publish.

WhatsApp templates (off until Meta approves): `saf_interview_invited` [firstName, circularTitle, bookingUrl], `saf_interview_booked` [firstName, date, time, place], `saf_interview_upcoming` [firstName, date, time], `saf_final_interview_invited` [firstName, circularTitle, bookingUrl].

## 2. Reminders

| Kind | Opened | Recipients | Closed |
|---|---|---|---|
| `applications.sort` | (P2) | sorters | queue empty |
| `shortlist.approve` | submit | HR users + CEO (+ active delegate with `shortlist.approve`) | approve / return (all closed, first wins) |
| `feedback.submit` | completion | each non-excused panel member | that member submits / is excused / no-show |
| `ceo.choice` | SOME_LIKE | CEO (+ delegate with `selection.decide`) | CEO choice (P4) |
| `routing.blocked` | all reviewers excused | HR | a reviewer is added and submits |
| `noshow.decide` | no-show | HR | re-invite / reject |
| `invitation.expired` | invitation expires | HR | re-invite / reject / withdraw |

Escalation after 3 working days goes to HR. CEO items are sent to HR as an FYI ([P1/08 §7](../phase-1-foundation/08-notifications-templates.md)).

## 3. Scheduled actions and jobs

| Name | Kind | When | Idempotency |
|---|---|---|---|
| `interview.complete` | scheduled action (holdable by HR, e.g. while sorting out a no-show) | `ends_at` | key `interview.complete:<interviewId>`; processor exits unless the interview is BOOKED |
| `rejection.send` | scheduled action | 20–48 h random (P4 details) | key `rejection.send:<applicationId>:<stage>` |
| `interview.booking_reminders` | cron hourly | — | `reminder_sent_at` set in the same UPDATE that selects (`UPDATE … RETURNING`) |
| `interview.upcoming` | cron hourly :05 | — | dedupe key `interview.upcoming:<interviewId>:<audience>:<channel>:<recipient>` |
| `interview.expire_invitations` | cron hourly :10 | — | conditional UPDATE on status OPEN |
| `interview.complete` sweep | cron every 15 min | — | re-enqueue only actions in PENDING/ENQUEUED |

## 4. Attachments: `.ics`

`lib/ics.js` builds RFC 5545 text, attached to `interview.booked` and `interview.rescheduled` as `invite.ics`, content type `text/calendar; method=REQUEST`. Cancellations send `method=CANCEL`.
- Panel copies use `ORGANIZER:mailto:hr@…` with the panel members as attendees.
- The candidate copy lists only the candidate, so panel email addresses are never exposed to candidates.

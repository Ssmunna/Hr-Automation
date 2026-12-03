# D1 · P3 · 08 Test Cases: Sorting & Interviews

Types: **U** unit · **I** integration · **E** end-to-end. Time-dependent tests use the fake clock (`test/helpers/clock.js`, `vi.setSystemTime` + the scheduler's `now()` injected).

## Assignments (H-07)

| ID | Type | Case | Expected |
|---|---|---|---|
| AS-01 | I | Assign a user without the CV_SORTER role | 400 not eligible |
| AS-02 | I | Assign a tech reviewer on a non-tech circular | 400 |
| AS-03 | I | Supervisor of Marketing assigns on an Engineering circular | 403 |
| AS-04 | I | Remove an interviewer who owns a booked future interview | `INVALID_STATE` |
| AS-05 | I | Assign the first sorter while 4 applications are unsorted | `applications.sort` reminder opened for them |

## Sorting and shortlist (H-08, H-09)

| ID | Type | Case | Expected |
|---|---|---|---|
| SO-01 | I | Non-assigned staff opens `/circulars/:id/sorting` | 404 |
| SO-02 | I | Mark NOT_SHORTLIST without a note | 400 |
| SO-03 | I | Mark HOLD | Application ON_HOLD with the note as reason; leaves the queue |
| SO-04 | I | Two sorters mark the same application differently | One item, last mark wins, both in audit |
| SO-05 | I | First mark | `editable_until` set; candidate edit → `INVALID_STATE` |
| SO-06 | I | Submit an empty batch | `INVALID_STATE` |
| SO-07 | I | Submit 2 shortlist + 1 not-shortlist | Batch SUBMITTED; 2 apps SHORTLIST_PENDING, 1 APPLIED; `shortlist.approve` reminders for every HR user and the CEO |
| SO-08 | I | Mark a new application while batch 1 is SUBMITTED | Goes into batch 2 (DRAFT) |
| SO-09 | I | HR approves, then CEO approves | HR: 200; CEO: `INVALID_STATE` with `decidedBy` = HR |
| SO-10 | I | Approve | 2 apps INTERVIEW_INVITED, 2 invitations + tokens, outbox `interview.invited` ×2; 1 app REJECTED (NOT_SHORTLISTED) with a `rejection.send` action whose run_at is within 20–48 h and outside 21:00–09:00 |
| SO-11 | I | Approve with no interviewer assigned | `INVALID_STATE` |
| SO-12 | I | Approve when one shortlisted app was put on hold after submit | That app skipped and listed; others processed |
| SO-13 | I | Return with comment | Batch RETURNED; apps back to APPLIED; reminders closed; sorters notified |
| SO-14 | I | Delegate with `shortlist.approve` approves during an active delegation | 200; `on_behalf_of_user_id` = CEO in shortlist and audit |
| SO-15 | E | Sorter sorts with keyboard S/N/H and submits | Matches *CV sorting.png* and *CV sorting submit confirm.png* |

## Slots (H-10)

| ID | Type | Case | Expected |
|---|---|---|---|
| SL-01 | I | Create 10:00–10:30 then 10:15–10:45 | Second → 409 `SLOT_OVERLAP` with the clashing slot |
| SL-02 | I | Create 10:00–10:30 then 10:30–11:00 | Both created |
| SL-03 | I | Weekly repeat 4 weeks where week 3 clashes | 409, nothing created |
| SL-04 | I | Online slot with `http://` link | 400 |
| SL-05 | I | Interviewer creates a FINAL-round slot | 403 |
| SL-06 | I | Cancel a booked slot | `INVALID_STATE` |
| SL-07 | U | `fromDhaka('2026-12-08','10:00')` | `2026-12-08T04:00:00Z` |

## Booking (H-11)

| ID | Type | Case | Expected |
|---|---|---|---|
| BK-01 | I | Booking page lists only slots of assigned interviewers, right round, ≥ 12 h ahead, before expiry | Exact set |
| BK-02 | I | Two parallel bookings of the same slot (Promise.all, two candidates) | One 201, one 409 `SLOT_TAKEN`; one interview row |
| BK-03 | I | Same candidate books twice in parallel (two tabs) | One booking; second → `INVALID_STATE` |
| BK-04 | I | Book | Interview BOOKED, slot BOOKED, invitation BOOKED, app INTERVIEW_BOOKED, `interview.complete` action at `ends_at`, `interview.booked` to candidate and panel with `.ics` |
| BK-05 | I | Tech circular booking | Panel = owner + every active tech reviewer |
| BK-06 | I | Candidate cancels 13 h before / 11 h before | OK, slot reopened, action cancelled / `INVALID_STATE` |
| BK-07 | I | Candidate reschedules | Old RESCHEDULED, new BOOKED with `replaces_interview_id`; old slot OPEN; `.ics` CANCEL + REQUEST |
| BK-08 | I | Expired token | 410 |
| BK-09 | I | `interview.complete` at `ends_at` (fake clock) | COMPLETED; app INTERVIEWED; one `feedback.submit` reminder per panel member |
| BK-10 | I | No-show after start | NO_SHOW; app ON_HOLD with reason; feedback reminders closed; `noshow.decide` for HR |
| BK-11 | I | No-show before the start time | `INVALID_STATE` |
| BK-12 | I | HR re-invites after no-show | Old invitation REVOKED, new one OPEN; app INTERVIEW_INVITED; old link → 410 |
| BK-13 | U | `.ics` for a booking | Valid VCALENDAR; UTC times; candidate copy has no panel emails |
| BK-14 | E | Mobile booking → confirmation → manage → reschedule | Matches *Interview booking.png*, *Booking confirmed.png*, *Reschedule or cancel.png* |

## Feedback and routing (H-12)

| ID | Type | Case | Expected |
|---|---|---|---|
| FR-01 | U | `route()` table: (2,2,2) → ALL_LIKE · (2,2,1) → SOME_LIKE · (2,2,0) → NONE_LIKE · (2,1,1) → null · (0,0,0) → blocked · (1,1,1) → ALL_LIKE · (1,1,0) → NONE_LIKE · (3,3,2) → SOME_LIKE | As listed |
| FR-02 | I | Panel of 2 both Like | App FINAL_INVITED; FINAL invitation + `final_interview.invited` |
| FR-03 | I | 1 of 2 Like | App CEO_CHOICE_PENDING; `ceo.choice` reminder for the CEO |
| FR-04 | I | 0 of 2 Like | App REJECTED (AFTER_INTERVIEW); rejection action scheduled |
| FR-05 | I | Both reviewers submit at the same moment (parallel) | Routing runs exactly once |
| FR-06 | I | Submit feedback before the interview starts | `INVALID_STATE` |
| FR-07 | I | Submit twice | 409 |
| FR-08 | I | Member reads others' feedback before submitting / after | 403 / 200 |
| FR-09 | I | HR excuses the only missing reviewer | Routing runs on the remaining reviewers |
| FR-10 | I | HR excuses every reviewer | `routing.blocked` reminder for HR; no routing |
| FR-11 | I | HR reopens feedback before / after routing | Feedback removed + reminder reopened / `INVALID_STATE` |
| FR-12 | I | Tech circular, panel Like + tech reviewer Dislike | SOME_LIKE |
| FR-13 | I | Template with the word "selected" for `final_interview.invited` | Publish blocked |

## Reminder jobs (H-13)

| ID | Type | Case | Expected |
|---|---|---|---|
| RJ-01 | I | Invited 47 h ago / 49 h ago, not booked | No reminder / one reminder; running the job again sends nothing more |
| RJ-02 | I | Interview starts in 23.5 h; job runs twice in the hour | One `interview.upcoming` per recipient and channel |
| RJ-03 | I | Invitation past `expires_at` | EXPIRED; `invitation.expired` reminder for HR; link → 410 |
| RJ-04 | I | Booking reminder job when the candidate booked meanwhile | Nothing sent |

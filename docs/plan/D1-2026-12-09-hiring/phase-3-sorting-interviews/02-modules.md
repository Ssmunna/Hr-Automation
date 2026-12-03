# D1 · P3 · 02 Modules: Sorting & Interviews

Cards H-07 … H-13 ([00-scope](../00-scope.md)). Day: Sun 6 – Mon 7 Dec. Assigned staff sort CVs, and HR or the CEO approves the shortlist. Candidates book interview slots, panels and tech reviewers give feedback, and SAF routes each candidate by the Like count.

Application states used here: [P2/04 §2](../phase-2-circular-intake/04-workflows.md). Design PNGs: [design §9](../../design/00-design-implementation.md).

## 1. Modules added

| Module | Owns | Purpose |
|---|---|---|
| `assignments` (inside `circulars`) | `circular_assignments` | Assign / remove sorters, interviewers, tech reviewers per circular |
| `shortlists` | `shortlists`, `shortlist_items` | Sorting marks, submit, approve (HR or CEO, first wins), return |
| `rejections` | — (uses applications + core `scheduled_actions`) | `reject(tx, ctx, app, stage, reason)`: status, scheduled email, reopen. The minimum is built in H-09; templates, toggles and holds are finished in H-17 (P4) |
| `slots` | `interview_slots` | Availability calendar, repeat weekly, cancel free slots |
| `interviews` | `interview_invitations`, `interviews`, `interview_panel_members` | Invitations + booking tokens, booking/reschedule/cancel, panel, no-show, completion, `.ics` |
| `feedback` | `interview_feedback` | Feedback and tech-review forms, routing engine |

## 2. Assignments (H-07)

- **Who assigns:** HR (all circulars); a supervisor of the circular's department (`circular.assign`, D).
- **Eligibility** (checked on assign):

  | Assignment | User must hold |
  |---|---|
  | CV_SORTER | `CV_SORTER` role, global or for the circular's department |
  | INTERVIEWER | `INTERVIEWER` role, global or for the department |
  | TECH_REVIEWER | `TECH_REVIEWER` role (global) **and** `circulars.is_tech_role = true` |

- **Remove:** sets `removed_at`. Blocked with `INVALID_STATE` while the user owns a BOOKED future interview on this circular (reschedule first). Removing a sorter closes their `applications.sort` reminder. Removing an interviewer hides their open slots from this circular's candidates.
- **Screen:** *Circular detail assignments.png*. Three columns (CV sorters · Interviewers · Tech reviewers, the last only on tech circulars) with avatars, "Add" picker that lists only eligible users, and Remove.
- Assigning the first sorter while unsorted applications exist opens the `applications.sort` reminder for them.

## 3. CV sorting (H-08)

**Who:** users with an active CV_SORTER assignment on the circular, and HR. Anyone else gets `404` (they cannot even see the circular's sorting page).

**Screen** (*CV sorting.png*), at `/app/circulars/:id/sort`:
- Left: the queue of APPLIED applications not yet marked in the editable batch, oldest first, with counters "To sort 12 · Shortlisted 5 · Not shortlisted 3 · On hold 1".
- Middle: CV viewer.
- Right: key answers (expected salary, experience, custom fields) and the decision buttons **Shortlist**, **Not shortlisted** (note ≥ 5 characters), **Hold** (note).
- Keyboard: `S` / `N` / `H`, `J`/`K` to move between applications.

**Rules**
1. A mark writes a `shortlist_item` into the circular's **editable batch** (DRAFT or RETURNED), creating batch `n+1` if none exists. Marking the same application again in that batch updates the item. The last mark wins and is audited.
2. The first mark on an application sets `applications.editable_until = now()`, which ends candidate editing.
3. **Hold** applies at once: the application → ON_HOLD (reason = note) and drops out of the queue. Releasing the hold puts it back in the queue.
4. **Submit shortlist** (any assigned sorter or HR) is allowed when the batch has at least one SHORTLIST or NOT_SHORTLIST item. A confirm dialog shows the counts (*CV sorting submit confirm.png*). Effects:
   - batch → SUBMITTED;
   - SHORTLIST items → application SHORTLIST_PENDING; NOT_SHORTLIST items stay APPLIED until approval;
   - reminders `shortlist.approve` for every HR user and the CEO; event `shortlist.submitted`;
   - each sorter's `applications.sort` reminder closes if the queue is now empty.
5. While a batch waits for approval, sorters keep marking new applications into the next draft batch.

## 4. Shortlist approval (H-09)

**Who:** `shortlist.approve`, held by HR and the CEO (Q12). Whoever acts first decides. The second person sees *Shortlist approval already handled.png*: "Approved by Safwana Rahman at 10:42 AM".

**Screen** (*Shortlist approval.png*), at `/app/circulars/:id/shortlist`:
- Two lists: **Shortlisted** (name, expected salary, sorter, note) and **Not shortlisted** (with notes).
- Header warning when no interviewer is assigned, or when the assigned interviewers have fewer open FIRST-round slots in the booking window than shortlisted candidates.
- Actions: **Approve** and **Return** (comment required).

**Approve** (one transaction, `Idempotency-Key`):
1. Batch → APPROVED, `decided_by_id`, `decided_at` (plus `on_behalf_of` for a delegate).
2. Each SHORTLIST item:
   - application → INTERVIEW_INVITED;
   - an `interview_invitations` row (FIRST, expires `invited_at + hiring.booking_window_days`);
   - an `INTERVIEW_BOOKING` token (unlimited uses until expiry, so the same link manages the booking);
   - outbox `interview.invited`.
3. Each NOT_SHORTLIST item: `rejections.reject(stage NOT_SHORTLISTED, reason = sorter note)`. The application → REJECTED and the email is scheduled 20–48 h later.
4. Close every `shortlist.approve` reminder; outbox `shortlist.approved` → sorters.

Approve is **blocked** (`INVALID_STATE`) when no interviewer is assigned. Low slot count is only a warning; it also sends `slots.needed` to the assigned interviewers.

**Return:** batch → RETURNED with a comment, SHORTLIST_PENDING applications → APPLIED, reminders closed, event `shortlist.returned` → sorters. Sorters edit the items and submit again.

## 5. Interviewer availability (H-10)

**Screen** (*Availability.png*, *Availability with new slot (overlap blocked).png*), at `/app/availability`:
- Week calendar of the user's own slots: open = outline, booked = teal with the candidate's name, cancelled are hidden.
- **New slot** drawer fields:
  - date, start time, duration (`hiring.slot_durations` 30/45/60);
  - round (FIRST; FINAL only for the CEO);
  - mode: On-site (office location, default from settings) or Online (meeting link, `https://` only);
  - circular (optional: "Any circular I'm assigned to");
  - repeat weekly for N weeks (≤ `hiring.max_repeat_weeks` = 8).
- An overlap returns `CONFLICT` with the clashing slot. The drawer shows "This overlaps your 10:00–10:30 slot" and creates nothing; a weekly series is checked for every occurrence first.
- **Cancel** a free slot (single or the rest of the series). A booked slot cannot be cancelled here; open the interview and reschedule or cancel it.

**Who:** users with `slot.manage_own` (INTERVIEWER, CEO, SUPERVISOR, TECH_REVIEWER). HR can create slots **for** an interviewer (`interview.reschedule`), and the audit records it.

## 6. Booking and interviews (H-11)

**Candidate booking page** (`/book/:token`, *Interview booking.png*, desktop variant): the candidate's name and position, slots grouped by day with time, duration and On-site/Online, and a **Book** button. It shows only:
- slots of the same round as the invitation;
- FIRST round: owners with an active INTERVIEWER assignment on this circular, and `slot.circular_id` null or this circular. FINAL round: slots owned by CEO-role users;
- OPEN slots starting between `now + hiring.min_booking_lead_hours` (12) and the invitation's `expires_at`.

If there are no slots: "No times are free right now. We'll email you when new times open." This also notifies HR (`slots.needed`).

**Book** (one transaction):
1. Lock the invitation (`SELECT … FOR UPDATE`); it must be OPEN and not expired.
2. `UPDATE interview_slots SET status = 'BOOKED' WHERE id = $slot AND status = 'OPEN'`. If 0 rows: `409 CONFLICT` and the page shows *Booking slot taken.png* with the remaining slots.
3. Insert the interview, copying time, mode, location and link from the slot.
4. Panel members: the slot owner (OWNER), plus each active TECH_REVIEWER assignment when the circular is a tech role.
5. Invitation → BOOKED; application → INTERVIEW_BOOKED (FIRST) or FINAL_BOOKED (FINAL).
6. Schedule action `interview.complete` at `ends_at` (idempotency key `interview.complete:<id>`).
7. Outbox `interview.booked`: the candidate gets an email with `.ics`; the panel gets email, in-app and Telegram with `.ics`.

**Confirmation page** (*Booking confirmed.png*): date and time with "Dhaka time", place with a map link or the online link, "Add to calendar", and the manage link.

**Reschedule or cancel by the candidate** (`/book/:token/manage`, *Reschedule or cancel.png*) is allowed until `hiring.reschedule_cutoff_hours` (12) before the start. After that the page says "Please contact HR" and shows the HR phone/email from settings.
- **Cancel:**
  - interview CANCELLED (reason "Cancelled by candidate");
  - slot OPEN, invitation OPEN;
  - application back to INTERVIEW_INVITED / FINAL_INVITED;
  - the `interview.complete` action is cancelled;
  - outbox `interview.cancelled` to the panel.
- **Reschedule:** cancel and book in one transaction. The new interview has `replaces_interview_id`, the old one becomes RESCHEDULED, and outbox `interview.rescheduled` goes out with an `.ics` CANCEL for the old time and a REQUEST for the new one.

**Staff** (`interview.reschedule`: HR, CEO, assigned interviewers on their own interviews):
- Interviews list (*Interviews list.png*): tabs Upcoming · Needs feedback · Past. Columns: candidate, circular, round, date-time, mode, panel avatars, status, feedback "1 of 2 submitted".
- Interview detail (*Interview detail.png*): candidate summary, time and place, panel with feedback status per member, and these actions:
  - **Add panel member**: from interviewers assigned to the circular. A warning is shown if they have their own slot at that time;
  - **Reschedule**: HR picks a slot for the candidate; same rules as the candidate, no cutoff;
  - **Cancel** (reason);
  - **Mark no-show**;
  - **Excuse reviewer**: HR, with a reason, removes a member from the expected feedback so routing can run.

**No-show** (slot owner or HR, allowed from the start time until feedback routing has run):
- interview NO_SHOW;
- the `interview.complete` action is cancelled if pending, and feedback reminders close;
- application → ON_HOLD with reason "No-show on 8 Dec 2026";
- HR gets reminder `noshow.decide`. From the application, HR chooses **Re-invite** (new invitation, same round) or **Reject** (stage AFTER_INTERVIEW).

**Completion** (scheduled action `interview.complete` at `ends_at`), if the interview is still BOOKED:
- it becomes COMPLETED;
- FIRST round: application → INTERVIEWED; open `feedback.submit` reminders for each non-excused panel member; outbox `interview.feedback_requested`;
- FINAL round: application → CEO_DECISION_PENDING (P4).

## 7. Feedback and routing (H-12)

**Forms:** panel members (OWNER, PANEL) fill the published `interview_feedback` form. TECH_REVIEWER members fill `tech_review`. Both have system fields `feedback.verdict` (RADIO Like / Don't like → `verdict`) and `feedback.reasoning` (TEXTAREA, ≥ 10 characters → `reasoning`). The seeded rating fields are Technical depth, Communication, Problem solving and Culture fit (1–5), and HR can change them in the form editor.

**Rules**
1. A member can submit once the interview has started (BOOKED past `starts_at`, or COMPLETED). Each member submits once; there are no edits after submitting. If someone made a mistake **before routing has run**, HR can **Reopen feedback** (reason required). That deletes the feedback row and its submission (the audit log keeps the full before-image) and reopens that reviewer's reminder. Once routing has run, feedback is final.
2. A panel member sees the other members' feedback only after submitting their own. HR, the CEO and the department supervisor always see all of it.
3. **Routing** runs in the same transaction as the last expected feedback, or as an "excuse reviewer" action. The interview row is locked first (`FOR UPDATE`), so two last submissions cannot both route.

| Expected reviewers n (non-excused) | Likes | Outcome | Application | Side effects |
|---|---|---|---|---|
| n ≥ 1 | n | ALL_LIKE | → FINAL_INVITED | FINAL invitation + token + outbox `final_interview.invited` |
| n ≥ 2 | 1 … n−1 | SOME_LIKE | → CEO_CHOICE_PENDING | reminder `ceo.choice` → CEO (and active delegates); outbox `ceo.interview_choice_requested` |
| n ≥ 1 | 0 | NONE_LIKE | → REJECTED | `rejections.reject(stage AFTER_INTERVIEW)`; email 20–48 h later |
| 0 (all excused) | — | not routed | stays INTERVIEWED | HR reminder `routing.blocked`: add a reviewer |

The same rule applies to tech and non-tech circulars (Q14, Q15); on tech circulars the tech reviewers are simply part of n. `interviews.routing_outcome` and `routed_at` are set, and outbox `routing.result` informs HR and the department supervisor.

**Screens:**
- *Feedback form.png*: candidate header and CV link, ratings, two large toggle cards "Like" / "Don't like", "Why?" textarea, Submit.
- *Tech review (submitted).png*: the read-only view after submitting.
- *Application detail feedback.png*: one card per reviewer.
- *Routing result banners.png* on application and interview detail: green "Both reviewers liked: invited to the final interview", amber "1 of 2 liked: waiting for the CEO's choice", red "No reviewer liked: rejection email scheduled 10 Dec, 9:00 AM".

## 8. Reminder jobs (H-13)

| Job | Schedule | Selects | Does |
|---|---|---|---|
| `interview.booking_reminders` | hourly | invitations OPEN, `invited_at ≤ now − hiring.booking_reminder_hours` (48), `reminder_sent_at` null, not expired | outbox `interview.booking_reminder`; set `reminder_sent_at` (one reminder only) |
| `interview.upcoming` | hourly at :05 | interviews BOOKED with `starts_at` in `[now + 23 h, now + 24 h)` | outbox `interview.upcoming` (candidate + panel); dedupe key per interview |
| `interview.expire_invitations` | hourly at :10 | invitations OPEN with `expires_at < now` | invitation → EXPIRED; reminder `invitation.expired` → HR ("Re-invite or reject") |
| `interview.complete` sweep | every 15 min | interviews BOOKED with `ends_at < now − 15 min` whose action is not DONE | re-enqueues the scheduled action (safety net; the reconciler normally covers this) |

## 9. Settings added

| Key | Default |
|---|---|
| `hiring.booking_window_days` | 7 |
| `hiring.min_booking_lead_hours` | 12 |
| `hiring.reschedule_cutoff_hours` | 12 |
| `hiring.booking_reminder_hours` | 48 |
| `hiring.slot_durations` | `[30, 45, 60]` |
| `hiring.max_repeat_weeks` | 8 |
| `hiring.default_office_location_id` | the default office location |
| `hiring.contact` | HR phone + email shown on candidate pages |

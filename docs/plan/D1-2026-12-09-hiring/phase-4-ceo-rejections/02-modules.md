# D1 · P4 · 02 Modules: CEO Decision & Rejections

Cards H-14 … H-17 ([00-scope](../00-scope.md)). Day: Mon 7 Dec. The CEO decides whether to interview candidates the panel was split on, runs the final interview, and selects or rejects. Rejections go out on their own at every stage, after a random 20–48 h delay that HR can hold.

Design PNGs: *CEO choice take the final interview*, *Final interview invitation*, *Booking slot taken (final interview, online)*, *CEO final decision*, *CEO final decision select confirm*, *CEO final decision decided*, *My tasks CEO*, *My tasks acting for the CEO*, *7 Polite rejection*, *6 Final interview invitation (CEO)*, *Status page polite rejection*.

## 1. Modules added or completed

| Module | Owns | Purpose |
|---|---|---|
| `selections` | `ceo_decisions` | CEO choice (take interview / reject), final decision (select / reject), decisions inbox |
| `rejections` (completed) | — (applications + `scheduled_actions`) | Stage templates, random time, toggles, hold / cancel / reopen, the `rejection.send` processor |

`interviews` from P3 is reused unchanged for the final round. The only differences are `round = FINAL` and that the slots come from CEO-role users.

## 2. Decisions inbox (CEO, delegate)

`/app/decisions` lists everything waiting on the CEO, oldest first, in two groups: **Choose: take the final interview?** (CEO_CHOICE_PENDING) and **Final decision** (CEO_DECISION_PENDING). Each row shows candidate, position, how long it has waited and the reviewers' verdicts. My Tasks (P5) shows the same items through the reminders.

A delegate with `selection.decide` in an active delegation sees the same screens. An amber banner reads "Acting on behalf of the CEO (until 12 Dec 2026)" (*My tasks acting for the CEO.png*). Decisions record `on_behalf_of_user_id`.

## 3. CEO choice (H-14)

**When:** routing gave SOME_LIKE (P3).

**Screen** (`/app/decisions/:applicationId`, *CEO choice take the final interview.png*):
- Candidate header: name, position, expected salary, CV link.
- Reviewers side by side: one card each with name, role (Panel / Tech review), verdict, ratings and reasoning.
- First-round interview details.
- Actions: **Take the final interview** and **Reject** (note required, internal only).

**Effects** (one transaction, Idempotency-Key):

| Choice | Effects |
|---|---|
| Take the final interview | `ceo_decisions` (INTERVIEW_CHOICE, TAKE_INTERVIEW); application → FINAL_INVITED; FINAL invitation + token; outbox `final_interview.invited`; close `ceo.choice` reminders |
| Reject | `ceo_decisions` (INTERVIEW_CHOICE, REJECT, note); `rejections.reject(stage CEO_DECLINED_INTERVIEW)`; close reminders |

A second click or a second decider hits the partial unique `ux_ceo_decisions_live` → `INVALID_STATE` with who decided and when.

## 4. Final-interview invitation (H-15)

- **Sent** when routing gives ALL_LIKE, or when the CEO chooses Take the final interview.
- **Email** (`final_interview.invited`, *6 Final interview invitation (CEO).png*):
  - says "**invited to the final interview**", never "selected";
  - shows the office location with its map link for on-site slots;
  - has the booking link, which shows the CEO's FINAL-round open slots (P3 booking page, round FINAL).
- **Staff view** (*Final interview invitation.png*):
  - green "Invited to the final interview" card with where, and when the invitation was emailed ("The booking link works until 10 Dec");
  - the CEO's open slots as the candidate sees them, with On-site / Online labels.
- **If the CEO has no FINAL slots** in the booking window, `slots.needed` goes to the CEO and HR. The candidate page shows "No times are free right now…".
- **Booking, reschedule, cancel, reminders, `.ics`, no-show** work exactly as in P3. The application moves FINAL_INVITED ⇄ FINAL_BOOKED.
- **Completion** (`interview.complete` on a FINAL interview): application → CEO_DECISION_PENDING; reminder `ceo.decide` (CEO + delegate); outbox `ceo.decision_requested`. There is no feedback form for the final round; the decision is the outcome.

## 5. CEO final decision (H-16)

**Screen** (*CEO final decision.png*):
- Candidate header.
- First-round feedback cards (collapsed).
- Final interview time and place.
- Expected salary from the application.
- Actions: **Select** and **Reject** (note required).

**Select** shows a confirm dialog (*CEO final decision select confirm.png*): "Select Tanvir Ahmed for Backend Engineer (Node.js)? HR and you will be notified. The candidate is not told yet; the offer is sent from the offer form." Confirming:
- `ceo_decisions` (FINAL, SELECT); application → SELECTED; close `ceo.decide` reminders;
- outbox `selection.selected` → HR + CEO (email, in-app);
- the decided view (*CEO final decision decided.png*) shows "Selected by the CEO on 7 Dec 2026, 4:10 PM".

**D1 → D2 bridge:** from 9 to 16 Dec there is no offer form yet. The SELECTED application shows a grey info banner: "Offer: send it outside SAF for now. On 17 Dec record it in SAF (Offers → Record an offer already sent)". D2 card O-02 adds that action. Nothing is sent to the candidate automatically in D1 after Select.

**Reject:** `ceo_decisions` (FINAL, REJECT, note); `rejections.reject(stage AFTER_CEO)`.

## 6. Rejection pipeline (H-17)

One service handles all four stages (Q16):

| Stage | Raised by | Event / template | Default wording idea |
|---|---|---|---|
| NOT_SHORTLISTED | shortlist approval | `rejection.not_shortlisted` | Thank you, we've moved forward with other candidates |
| AFTER_INTERVIEW | routing NONE_LIKE; HR after no-show / expired invitation | `rejection.after_interview` | Thank you for interviewing with us… |
| CEO_DECLINED_INTERVIEW | CEO choice Reject | `rejection.ceo_declined_interview` | Thank you, we won't be moving forward… |
| AFTER_CEO | CEO final Reject | `rejection.after_ceo` | Thank you for meeting our CEO… |

All four share the *7 Polite rejection* layout. None of them reveals a reason, feedback or names.

**`rejections.reject(tx, ctx, application, stage, reason)`:**
1. `transition(→ REJECTED)` with `rejection_stage`, `rejection_reason` (internal) and `rejected_at`.
2. Revoke open invitations and their tokens; cancel any BOOKED interview of this application (reason "Application rejected") and its `interview.complete` action; close every open reminder of this application.
3. If the stage's event is enabled (`notification_events.is_enabled`) **and** its CANDIDATE × EMAIL rule is on:
   - schedule `rejection.send` with `run_at = pickRunAt(now, settings.delays.rejection_min, settings.delays.rejection_max)`, inside the window and outside quiet hours;
   - idempotency key `rejection.send:<applicationId>:<stage>`;
   - store `rejection_action_id`.
4. Otherwise `rejection_action_id` stays null and the UI shows "No email (turned off for this stage)".
5. Audit.

**Processor `rejection.send`:** it re-reads the application and does nothing unless the status is still REJECTED with the same stage. Otherwise it emits `rejection.<stage>` with no further delay. When that email is SENT, the status page starts showing the polite message.

**Hold, cancel, reopen** (HR, `application.reject`). These are available on application detail next to "email scheduled 10 Dec, 9:00 AM" and on the Scheduled actions screen (P5):

| Action | Allowed when | Effect |
|---|---|---|
| Hold | action PENDING/ENQUEUED | action ON_HOLD (reason). The application stays REJECTED; no email until resumed |
| Resume | action ON_HOLD | action re-enqueued. If `run_at` has passed, it runs now (quiet hours respected: next allowed minute) |
| Cancel email | action not DONE | action CANCELLED (reason). The application stays REJECTED, and no email is ever sent for this stage |
| **Reopen** | application REJECTED and the rejection email not yet sent (action not DONE and no SENT notification for this stage) | cancel the action; `transition(REJECTED → ON_HOLD, reason "Reopened: …")`; supersede live `ceo_decisions`; clear the rejection fields. HR then releases the application to APPLIED or re-invites it (first or final round) |

Reopening after the email has gone out is refused with `INVALID_STATE` ("The candidate has already been told"). HR handles such cases by hand.

**Toggles:** each stage's event can be switched off in the notification rules matrix (P5). Switching it off affects only rejections raised **after** the change. Already-scheduled emails are held or cancelled individually, or in bulk from the Scheduled actions screen filtered by type.

## 7. Settings used

| Key | Default |
|---|---|
| `delays.rejection_min` / `delays.rejection_max` | 1,200 / 2,880 minutes (20–48 h) |
| `reminders.quiet_start` / `quiet_end` | 21:00 / 09:00 Asia/Dhaka |
| `hiring.offer_bridge_note` | the D1 → D2 banner text on SELECTED applications (removed in D2) |

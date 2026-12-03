# D1 · Hiring Live: Wednesday 9 December 2026

**Delivers everything hiring needs.** On 9 Dec a supervisor can post a circular and HR can publish it. Candidates can apply from the job page or by email. Assigned staff sort CVs, and HR or the CEO approve the shortlist. Candidates book interviews, panels and tech reviewers give feedback, and SAF routes candidates to the CEO. The CEO interviews and decides; rejections go out on their own after a random delay. Reminders, notifications and the admin editors all work.

Built with Claude Code (one task card = one session = one PR), reviewed by Munna. Decisions: [../00-decisions.md](../00-decisions.md).

## 1. Scope

| # | Feature | Phase | Notes / decisions |
|---|---|---|---|
| 1 | Login, invitations, roles (global, department, per-circular assignment), delegation records | P1 | Q38, [02](phase-1-foundation/02-roles-permissions.md) |
| 2 | Departments, office locations, settings, weekend days, holidays | P1 | Q43 |
| 3 | Dynamic forms engine + renderer; email + in-app notifications; outbox, queues, scheduled actions, daily digest, escalation, quiet hours | P1 | [07](phase-1-foundation/07-form-builder.md), [08](phase-1-foundation/08-notifications-templates.md), [09](phase-1-foundation/09-queues-scheduler.md) |
| 4 | Circular: supervisor fills dynamic circular form; HR approves, edits or returns; tech-role flag; close circular | P2 | Q20 |
| 5 | Public job list + job page + ready-to-paste text (Facebook/Bdjobs/LinkedIn) | P2 | Auto-post to Facebook after D2 (Q48) |
| 6 | Application form (minimal + letter fields, WhatsApp consent), duplicate check per circular, greeting (email; WhatsApp when enabled), status link | P2 | Q21 |
| 7 | Email intake: `jobs@` polled every 5 min → lead with CV → auto-reply with form link → lead becomes an application | P2 | Q33 |
| 8 | Applications dashboard grouped by department → circular → status; search; filters on dynamic answers; bulk actions; CSV export | P2 | — |
| 9 | Assignments per circular: CV sorters, interviewers, tech reviewers | P3 | Q13 |
| 10 | CV sorting: shortlist / not shortlisted / hold with notes; submit shortlist; daily reminder to sorters | P3 | Q11 |
| 11 | Shortlist approval by HR **or** CEO (first one wins); return with comment | P3 | Q12 |
| 12 | Interviewer availability calendar (slots, repeat weekly), on-site with office location or online with link | P3 | Q17 |
| 13 | Invitation with booking link; candidate books (no double booking); confirmations to both sides with `.ics`; candidate reschedule/cancel until 12 h before; HR reschedule, no-show | P3 | — |
| 14 | Interview panel: slot owner + extra assigned interviewers; separate feedback each | P3 | Q18 |
| 15 | Feedback form (structured questions + reasoning + Like/Dislike) for panel and tech reviewers; daily reminder until submitted | P3 | Q13–Q15 |
| 16 | Routing: all Like → final-interview invitation; some Like → CEO chooses; none → auto reject (delayed) | P3 | Q14, Q15 |
| 17 | Reminder jobs: not booked after 48 h; interview in 24 h | P3 | — |
| 18 | CEO choice screen (take interview / reject) with reviewers' reasoning side by side | P4 | — |
| 19 | Final-interview invitation ("invited to the final interview") with office location + CEO slot booking | P4 | Q19 |
| 20 | CEO decision after the interview: Select / Reject, daily reminder until decided | P4 | — |
| 21 | Rejection emails at every stage (not shortlisted, after interview, CEO declined interview, after CEO), random 20–48 h, quiet hours, each toggleable, holdable | P4 | Q16 |
| 22 | Select → candidate marked SELECTED, HR + CEO notified. Offer form, offer email and onboarding arrive in D2 (17 Dec) | P4 | Until 17 Dec HR sends offers manually for anyone selected 9–16 Dec, then records them in SAF on 17 Dec |
| 23 | Admin editors: form editor (add/edit/reorder/version/publish), template editor (variables, preview, test send, versions), notification-rules matrix, scheduled-actions screen (hold/cancel/run now), delivery log, audit viewer | P5 | Q4 |
| 24 | Telegram for staff: link via bot, reminders and approvals; WhatsApp adapter ready and switched off until Meta approves | P5 | Q35, Q36 |
| 25 | My Tasks home page; candidate data anonymisation job (12 months) | P5 | Q47 |
| 26 | E2E tests, HR walkthrough, production setup with real departments/users/templates, go-live | P6 | — |

**Not in D1:** offer onwards (D2); Facebook auto-post, Google Calendar sync and job-portal APIs (later, per decisions).

## 2. Phases and task cards

**UI cards follow the finished design.** Before writing UI code, a session reads [../design/00-design-implementation.md](../design/00-design-implementation.md) (tokens, components, routes, status labels) and opens the PNGs listed for its card in §9 of that file.

Phase 1 cards (F-01 … F-12) are in [phase-1-foundation/12-tasks-timeline.md](phase-1-foundation/12-tasks-timeline.md). Phase 2–6 detail files are written: each of P2–P5 has `02-modules`, `03-database` (+ `.prisma` and extras SQL in P2–P4), `04-workflows`, `05-notifications`, `06-api` and `08-test-cases`; P6 has `08-e2e-tests`, `09-uat` and `10-go-live`. The full application state machine is in [phase-2-circular-intake/04-workflows.md](phase-2-circular-intake/04-workflows.md).

### P2 · Circular & intake: `phase-2-circular-intake/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| H-01 | Hiring schema: circulars, assignments, candidates, applications, status history, leads, consents, saved views (`hiring.prisma` + extras) | F-03 | 3 | Migration applies; unique (circular, candidate); trigram search index |
| H-02 | Circular API + screens: create from circular form, submit, HR approve/edit/return, close, tech flag, slug | H-01, F-09 | 4 | Supervisor (dept-scoped) creates; HR approves; reminder opens/closes; audit rows |
| H-03 | Public job list/page + ready-to-paste text generator | H-02 | 2 | Published circular visible at `/jobs/:slug`; closed one shows "closed" |
| H-04 | Application submit (public): form, CV upload, consent, duplicate check, greeting event, status link | H-01, F-08, F-09 | 4 | Same email twice on one circular → 409; greeting notification row; candidate status page by token |
| H-05 | Email intake: Gmail poll `jobs@`, lead + attachment, auto-reply with apply link, lead→application merge by token or email, label imported | H-04 | 4 | Same message polled twice → one lead; reply contains working link |
| H-06 | Applications dashboard: department → circular tree with counts, status chips, search, dynamic-answer filters, saved views, detail page (tabs Application · CV · Interviews · Feedback · Messages · History) with `ReadOnlySubmission`, bulk actions, CSV export | H-04 | 6 | Scoping (supervisor sees own dept only); export audited |

### P3 · Sorting & interviews: `phase-3-sorting-interviews/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| H-07 | Assignments UI/API (sorters, interviewers, tech reviewers per circular); eligibility by role | H-02 | 2 | Only users holding the role can be assigned |
| H-08 | CV sorting screen + submit shortlist; sorting reminders | H-06, H-07 | 4 | Non-assigned user → 404; submit closes sorter reminders, opens HR+CEO approval reminders |
| H-09 | Shortlist approve/return (HR or CEO), invitations + booking tokens, not-shortlisted rejections scheduled | H-08 | 3 | Second approver sees "already approved"; rejection actions get random run_at in window |
| H-10 | Interview schema + slot calendar (create, repeat weekly, delete free slots), exclusion constraint | H-01 | 4 | Overlapping slots rejected by DB |
| H-11 | Booking page + atomic booking, confirmations with `.ics`, reschedule/cancel rules, no-show, panel members | H-09, H-10 | 5 | Two parallel bookings of one slot → one wins, other gets 409 and fresh slots |
| H-12 | Feedback/tech-review forms, submission, reminders; routing rule engine (all/some/none) | H-11 | 4 | Routing table tests: 2/2 → final invite, 1/2 → CEO choice, 0/2 → rejection scheduled |
| H-13 | Booking-reminder and upcoming-interview jobs | H-11 | 1 | Not booked after 48 h → one reminder; 24 h before → one reminder |

### P4 · CEO decision & rejections: `phase-4-ceo-rejections/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| H-14 | CEO choice screen (take interview / reject) with feedback comparison | H-12 | 2 | Decision audited; reminder closed |
| H-15 | Final-interview invitation with location + CEO slot booking (reuses H-11) | H-14 | 2 | Email says "invited to the final interview"; map link present |
| H-16 | CEO decision Select / Reject with daily reminder; Select → SELECTED + notify HR/CEO | H-15 | 2 | Double click with same Idempotency-Key → one decision |
| H-17 | Rejection pipeline for all four stages (templates, random delay, quiet hours, toggles, hold) | H-09, H-12, H-16 | 2 | Run time always inside 20–48 h and outside 21:00–09:00; disabled stage → no email |

### P5 · Admin editors & channels: `phase-5-admin-channels/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| H-18 | Form editor UI (field list, edit drawer, reorder, preview, publish with diff, history) | F-09, F-10 | 5 | HR adds a field to the application form and publishes; old applications still render |
| H-19 | Template editor UI (Tiptap, variable picker, preview with real record, test send, versions) | F-08, F-10 | 5 | Unknown variable blocks publish; test email arrives |
| H-20 | Notification-rules matrix, scheduled-actions screen, delivery log with resend | F-07, F-08 | 3 | Toggling WhatsApp for an event changes the next dispatch |
| H-21 | Telegram: bot webhook, `/start <token>` linking, adapter, digest on Telegram | F-08 | 3 | Linked staff receives digest; blocked bot → link disabled |
| H-22 | Audit viewer + History drawer; My Tasks page; global search (`Ctrl K`); anonymisation job | F-07 | 5 | Anonymised candidate keeps counts, loses PII and files |

### P6 · Test & launch: `phase-6-test-launch/`

| Card | Title | Depends on | Effort (h) | Done when |
|---|---|---|---|---|
| H-23 | Playwright E2E: 12 scenarios incl. full hiring path (tech and non-tech), fakes for Gmail/Telegram/WhatsApp, shared fake clock, staging-only time-travel endpoint | all | 4 | Green on CI |
| H-24 | Staging UAT with HR on demo data; fix list | H-23 | 3 | HR sign-off sheet completed |
| H-25 | Production setup: `seed:import` (departments, users), templates/forms export-import from staging, office location, Gmail/Telegram credentials; deploy tag `d1.0.0`; runbook [10-go-live](phase-6-test-launch/10-go-live.md) | H-24 | 3 | Smoke test on production: test circular → application → rejection scheduled, then cleaned up |

**D1 effort:** P1 43 h + P2 23 h + P3 23 h + P4 8 h + P5 21 h + P6 10 h = **≈ 128 h** (+3 h for items the design added, see [design §7](../design/00-design-implementation.md)) of build work in 5½ days. That only fits with several Claude sessions running in parallel every day, with Munna reviewing (see risk P1 in [phase-1-foundation/12](phase-1-foundation/12-tasks-timeline.md)).

## 3. Day plan

| Day | Work (parallel sessions shown with ·) | Exit check that night |
|---|---|---|
| Thu 3 Dec | P1: F-01 · F-02 → F-03 · F-04 · F-11 · F-12 | Staging up, schema + seed applied |
| Fri 4 Dec | P1: F-05 → F-06 · F-07 → F-08 · F-09 → F-10 | Login, email via outbox, form renders, scheduled action fires |
| Sat 5 Dec | P2: H-01 → H-02 · H-04 → H-03 · H-05 · H-06 | Circular published, application received by web and by email |
| Sun 6 Dec | P3: H-07 · H-10 → H-08 → H-09 · H-11 | Shortlist approved, candidate booked a slot |
| Mon 7 Dec | P3: H-12 · H-13 · P4: H-14 → H-15 → H-16 · H-17 · P5: H-18 · H-19 | Full path to CEO decision and delayed rejection on staging |
| Tue 8 Dec | P5: H-20 · H-21 · H-22 · P6: H-23 → H-24 (HR, afternoon) → H-25 (evening) | Production deployed, smoke test passed |
| **Wed 9 Dec** | **Go-live.** First real circulars published; Munna on hypercare in the morning, then D2 starts | — |

## 4. Acceptance (what HR and the CEO check on 9 Dec)

1. A supervisor creates a circular; HR receives a notification, edits one line, approves; the job page is live and the paste text is ready.
2. A candidate applies from a phone and gets the greeting email. A second candidate emails a CV to `jobs@` and receives the apply link within 10 minutes.
3. Applications appear grouped by department and circular. A supervisor of another department cannot see them.
4. The assigned CV sorter gets a notification, shortlists 2 and rejects 1, and submits. HR and the CEO both get the approval request; the CEO approves first.
5. The shortlisted candidates get booking links and book slots, which the interviewer set earlier. A double booking attempt fails cleanly. Both sides get confirmations.
6. After the interview, the panel gets feedback requests and reminders. For the tech circular, two Likes send the candidate straight to the final interview, and one Like asks the CEO to choose.
7. The CEO invites a candidate, the candidate books a CEO slot, and the CEO selects them. HR is notified.
8. Rejected candidates are scheduled between 20 and 48 hours later, never at night. HR can see them in Scheduled actions and hold one.
9. HR changes the wording of the rejection template, previews it, and publishes it. HR adds a field to the application form; old applications still display correctly.
10. Staff who linked Telegram receive their 10:00 digest. Pending items escalate to HR after 3 working days.

## 5. Inputs needed for D1

| Input | From | Needed by |
|---|---|---|
| Google Workspace admin: service account with domain-wide delegation for `hr@` (send) and `jobs@` (read) | Munna | **Thu 3 Dec** |
| WhatsApp: SIM + trade license, start Meta verification | Munna/Admin | **Thu 3 Dec** (switch-on when approved) |
| Application form fields confirmation (Q21 list) and circular form fields | HR | Sat 5 Dec |
| Departments, staff users with roles, who are sorters/interviewers/tech reviewers | HR | Sun 6 Dec |
| Office address + Google Maps link | HR | Sun 6 Dec |
| Telegram bot (create via BotFather) | Munna | Mon 7 Dec |
| Wording for greeting, invitation, final-interview, rejection templates | HR | Mon 7 Dec (developer defaults otherwise; HR edits later in the template editor) |
| HR available for UAT | HR | Tue 8 Dec afternoon |

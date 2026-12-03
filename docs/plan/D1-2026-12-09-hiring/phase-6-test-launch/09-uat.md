# D1 · P6 · 09 Staging UAT with HR (H-24)

**When:** Tue 8 Dec, afternoon (2–3 hours). **Where:** `https://staging.saf.<domain>`. **Who:** Safwana (HR), the CEO for steps 7–8 (15 minutes), Munna driving the clock.

## Setup (Munna, before the session)

1. Deploy the release candidate tag `d1.0.0-rc.N` to staging and reset staging to the demo seed (`pnpm --filter api seed:demo --env staging`).
2. Staging email goes to `qa@<domain>` (`MAIL_REDIRECT_TO`). Open that inbox on a second screen so HR sees what candidates receive.
3. Real phones for the candidate pages: Munna's and HR's, on mobile data.
4. Staging admin has a **time-travel** button (`/app/admin/dev/clock`, staging only, Admin only). It advances the worker clock so delayed rejections and reminders can be shown in minutes.

## Sign-off sheet

HR ticks each line or writes what is wrong. Anything marked ✗ becomes a fix-list item with an owner and a "must fix before go-live" flag.

| # | Check | Expected | ✓ / ✗ | Note |
|---|---|---|---|---|
| 1 | Supervisor (demo Karim) creates a circular; HR gets a notification, edits one line, approves | Job page live; "Copy for Facebook" text correct | | |
| 2 | Apply from a phone on mobile data | Form easy to fill; CV upload works; greeting email arrives in the QA inbox | | |
| 3 | Same email applies again | "Already applied" page; status link re-sent | | |
| 4 | Send an email with a CV to staging `jobs@` | Auto-reply with link within 10 min; apply from the link; the lead shows as converted | | |
| 5 | Applications dashboard | Grouped by department and circular; filters and search work; Export CSV has no NID | | |
| 6 | Sorter shortlists 2, rejects 1, submits; HR approves | Booking emails arrive; rejection shown as "email scheduled …" | | |
| 7 | Candidate books, reschedules once; panel gets confirmations with calendar invites | Times in Dhaka time; map link opens | | |
| 8 | Feedback from 2 reviewers (one Like, one Dislike) → CEO choice → CEO takes the interview → candidate books CEO slot → CEO selects | CEO screens clear; HR notified; candidate gets **no** "selected" email | | |
| 9 | Time-travel 48 h | Rejection email arrives (never at night); the status page now shows the polite message | | |
| 10 | Hold a scheduled rejection, then cancel it | Not sent | | |
| 11 | HR edits the rejection wording in the template editor, previews with a real application, publishes | Next rejection uses the new wording | | |
| 12 | HR adds a field to the application form, publishes | New field on the apply page; old applications unchanged | | |
| 13 | Link Telegram; time-travel to 10:00 next working day | One digest with the open tasks | | |
| 14 | My Tasks page for HR and CEO | Shows exactly what is waiting | | |
| 15 | All screens compared with the design PNGs | No major visual differences | | |

**Sign-off:** "D1 hiring accepted for go-live on 9 Dec 2026", signed by HR, with the date and the open fix-list items marked "after go-live" (if any).

## Wording review (in the same session)

HR reads every candidate-facing template in the template editor preview:
- greeting;
- auto-reply;
- interview invitation;
- booking confirmation;
- 24 h reminder;
- final-interview invitation;
- the four rejections.

Changes are made live in the editor during the session; production gets the same text in H-25 by exporting and importing the templates (`pnpm --filter api templates:export|import`).

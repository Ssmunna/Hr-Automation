# D1 · P6 · 08 End-to-End Tests (H-23)

Playwright, run in CI against the local stack (API + worker + Postgres + Redis + MinIO in services). External providers are replaced by fakes:

| Provider | Fake | How tests read it |
|---|---|---|
| Gmail send | `FakeMailer` writes to table `test_outbox_mail` (test env only) | `mail.lastTo('tanvir@example.com')` → subject, html, links, `.ics` |
| Gmail intake | `FakeGmail` serving fixture messages | `gmail.push(fixture)` before `gmail.poll` |
| Telegram / WhatsApp | in-memory recorders | `telegram.sent`, `whatsapp.sent` |
| Clock | `FakeClock` shared by API and worker over Redis key `test:now` | `clock.set('2026-12-07T10:00:00+06:00')`, `clock.advance('49h')` then `jobs.drain()` |

`jobs.drain()` runs due repeatable jobs and scheduled actions at the fake time and waits until the queues are empty. Each test begins with `db.reset()` and `seed('demo')`:
- departments Engineering and Marketing;
- users: HR Safwana, CEO, supervisor Karim (Engineering), sorter Nusrat, interviewers Riad and Shahed, tech reviewer Imtiaz;
- an office location and the published seed forms and templates.

## Scenarios

| ID | Scenario | Steps (abridged) | Asserts |
|---|---|---|---|
| E2E-01 | **Tech circular, all like** | Karim creates "Backend Engineer (Node.js)" (tech) → HR edits a line, approves → assign Nusrat (sorter), Riad (interviewer), Imtiaz (tech) → Riad adds slots → candidate applies on mobile → Nusrat shortlists, submits → CEO approves → candidate books → clock to slot end → Riad + Imtiaz Like → candidate gets the final-interview email → books a CEO slot → clock to end → CEO selects | Status at each step; emails received in order; no email says "selected"; HR gets `selection.selected`; the delivery log shows every message |
| E2E-02 | **Non-tech, split panel → CEO takes** | Marketing circular, panel Riad + Shahed (added) → Riad Like, Shahed Dislike → CEO choice "Take" → final → CEO selects | CEO_CHOICE_PENDING reached; `ceo.choice` in CEO's My Tasks; decision recorded |
| E2E-03 | **Split panel → CEO rejects** | as E2E-02 but CEO rejects with a note | Rejection `ceo_declined_interview` scheduled 20–48 h, not in 21:00–09:00; after `clock.advance` + drain the email arrives; status page shows the polite message only then |
| E2E-04 | **None like** | both Dislike | Auto reject AFTER_INTERVIEW; HR holds the email from Scheduled actions; nothing sent after 48 h; resume → sent |
| E2E-05 | **Not shortlisted** | sorter marks NOT_SHORTLIST with a note → approve | Rejection scheduled; HR reopens before send → ON_HOLD → release → APPLIED |
| E2E-06 | **Email intake** | FakeGmail delivers an email with a PDF to `jobs@` → poll | Lead NEW→AUTO_REPLIED; candidate opens `/a/:token`, CV preattached, submits; lead CONVERTED; application source EMAIL |
| E2E-07 | **Double booking** | two browser contexts open the same booking slot and click Book together | One success page, one "slot taken" page with remaining slots |
| E2E-08 | **Reschedule and no-show** | candidate reschedules 20 h before → new time; HR marks no-show after start → re-invite → books again | Old interview RESCHEDULED; `.ics` CANCEL + REQUEST emails; ON_HOLD then INTERVIEW_INVITED |
| E2E-09 | **Reminders, digest, escalation** | leave `shortlist.approve` open; advance to the next working day 10:00, then 3 working days (skipping Fri + Sat) | One digest per day per user; Telegram digest for the linked user; on day 3 HR gets `reminder.escalated`; nothing on weekend days |
| E2E-10 | **Permissions** | Marketing supervisor tries the Engineering applications URL; interviewer opens an application before having an interview; sorter of circular A searches circular B's candidate | 404 / 404 / no result |
| E2E-11 | **Admin editors** | HR adds a field and publishes; edits the rejection template with an unknown variable (blocked), fixes it, publishes; previews with a real application | Old application renders its old version; new application shows the new field; the next rejection uses the new wording |
| E2E-12 | **Delegate** | CEO delegates `selection.decide` + `shortlist.approve` for 9–12 Dec → delegate approves a shortlist and selects a candidate | Banner shown; `on_behalf_of_user_id` set; audit shows "on behalf of CEO"; after the end date → 403 |

Visual checks: E2E-01 saves screenshots of the 12 main screens at 1440 × 900 and 360 × 800 as CI artifacts, named after the matching design PNG for side-by-side review.

CI time budget: ≤ 8 minutes. Scenarios run in parallel workers, each with its own database schema (`?schema=e2e_<worker>`).

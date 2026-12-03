# D1 · P2 · 08 Test Cases: Circular & Intake

Types: **U** unit (Vitest) · **I** integration (Supertest + real Postgres/Redis, fake Gmail) · **E** end-to-end (Playwright). Write the tests first; a card is done when its tests are green ([P1/11](../phase-1-foundation/11-dev-workflow-ci.md)).

## Circular (H-02, H-03)

| ID | Type | Case | Expected |
|---|---|---|---|
| CI-01 | I | Supervisor of Engineering creates a circular for Marketing | 403 `FORBIDDEN` |
| CI-02 | I | Supervisor creates for Engineering, submits | PENDING_APPROVAL; one ACTIVE `circular.approve` reminder per HR user; outbox `circular.submitted` |
| CI-03 | I | HR returns without a comment / with a comment | 400 / RETURNED, reminders closed, creator notified |
| CI-04 | I | HR edits then approves | PUBLISHED, `published_at`, `approved_by_id`, audit before/after; supervisor notified |
| CI-05 | I | Approve twice with the same Idempotency-Key | Same response; one audit row |
| CI-06 | I | Two circulars created in 2026 | Codes `CIR-2026-001`, `CIR-2026-002`; slugs unique |
| CI-07 | I | Change department after the first application | `INVALID_STATE` (field locked) |
| CI-08 | I | Deadline job on 21 Dec for deadline 20 Dec | CLOSED, `closed_by_id` null; `sorting.requested` only if unsorted > 0 and sorters assigned |
| CI-09 | I | HR reopens with a past deadline / a future one | 400 / PUBLISHED again, reason audited |
| CI-10 | I | `GET /public/jobs` | Only PUBLISHED with deadline ≥ today; no internal fields |
| CI-11 | E | Closed circular's job page | "This position is closed", no Apply button |
| CI-12 | U | Share text template for Facebook | Contains title, deadline, job URL; strict-mode render has no missing variable |

## Application submit (H-04)

| ID | Type | Case | Expected |
|---|---|---|---|
| AP-01 | I | Valid submit with CV and consent | 201; candidate, submission (NID not in `answers`, present in `answers_enc`), application APPLIED, history row, consent row, status token, outbox `application.received` |
| AP-02 | I | Same email (different case) on the same circular | 409 `ALREADY_APPLIED`; status-link email queued; no second application |
| AP-03 | I | Same email, different circular | 201; same candidate row reused, name/phone updated |
| AP-04 | I | Different email, same NID | 201; application flagged "Same NID as …" for HR |
| AP-05 | I | Submit after deadline (23:59:59 Dhaka passes) | `INVALID_STATE` |
| AP-06 | I | CV is an EXE renamed `.pdf` | 400 (magic bytes) |
| AP-07 | I | File id from another upload token | 400 |
| AP-08 | I | 6 submissions from one IP in 10 min | 6th → 429 |
| AP-09 | I | Required field hidden by `showIf` left empty | 201 (FB rule from P1) |
| AP-10 | I | Status page for a REJECTED application whose email is still scheduled | Step REVIEW, no rejection text |
| AP-11 | I | Status page after the rejection email is SENT | Polite message, no reason, no names |
| AP-12 | I | Candidate edits via status link before / after first sorting mark | 200 revision 2 with audit / `INVALID_STATE` |
| AP-13 | E | Mobile 360 px: open job → apply → errors shown → fix → submitted page | Matches *Apply form errors.png* and *Application submitted.png* |
| AP-14 | I | Consent unchecked | No consent row; WhatsApp notification SKIPPED "No WhatsApp consent" |

## Email intake (H-05)

| ID | Type | Case | Expected |
|---|---|---|---|
| EI-01 | I | Fake Gmail returns 3 new messages | 3 leads, attachments stored, CV flagged, label added, sync run SUCCEEDED |
| EI-02 | I | Same message polled twice | One lead |
| EI-03 | I | Subject contains `CIR-2026-014` | Lead circular = that circular |
| EI-04 | I | Subject "Application for Backend Engineer" (similar title) | Guessed circular; no guess below 0.4 similarity |
| EI-05 | I | Sender in `intake.portal_senders` | Lead NEW, no auto-reply |
| EI-06 | I | Message with `Auto-Submitted: auto-replied` / from our own domain | No auto-reply |
| EI-07 | I | Same sender twice within 24 h | One auto-reply |
| EI-08 | I | Reply in a thread that already has a lead | New lead linked by thread, no auto-reply |
| EI-09 | I | Apply via `/a/:token` | Prefilled; CV preattached; application source EMAIL; lead CONVERTED; token used |
| EI-10 | I | Token used twice | 410 `TOKEN_INVALID` |
| EI-11 | I | Web application with the email of an open lead (≤ 30 days) | Lead CONVERTED and linked |
| EI-12 | I | Gmail API 500 | Job retried with backoff; after the last attempt `integration.failed` to Admin; no partial lead |
| EI-13 | I | HR "Send apply link to …" on a portal lead | Email to the given address; lead AUTO_REPLIED |

## Dashboard and detail (H-06)

| ID | Type | Case | Expected |
|---|---|---|---|
| AD-01 | I | Supervisor (Engineering) lists applications | Only Engineering rows; tree counts match |
| AD-02 | I | Sorter assigned to circular A lists | Only circular A |
| AD-03 | I | Interviewer with no interview yet | Empty list; `GET /applications/:id` → 404 |
| AD-04 | I | Filter `a.can_join_30=true` and `a.experience_years.gte=3` | Correct rows; unknown key or sensitive key → 400 |
| AD-05 | I | Search "tanvr" | Finds "Tanvir Ahmed" (trigram) |
| AD-06 | I | Bulk hold 3 rows, one is INTERVIEW_BOOKED | 2 updated, 1 skipped with reason |
| AD-07 | I | Hold without reason | 400 |
| AD-08 | I | CSV export | File has no NID/sensitive columns; audit row with filters; `export.ready` in inbox |
| AD-09 | I | NID reveal by HR / by supervisor | Value + audit / 403 |
| AD-10 | I | Saved view with an unknown filter key | Key dropped on save; default view unique per page |
| AD-11 | U | `transition()` for every edge in `EDGES` and a sample of illegal ones | Legal edges pass; illegal ones → `INVALID_STATE`; stale version → `CONFLICT` |
| AD-12 | E | HR opens the dashboard at 1440 × 900 | Matches *Applications dashboard.png* (tree, chips, bulk bar after select) |

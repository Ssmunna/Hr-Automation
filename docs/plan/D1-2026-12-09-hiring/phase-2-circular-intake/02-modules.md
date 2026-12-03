# D1 · P2 · 02 Modules: Circular & Intake

Cards H-01 … H-06 ([00-scope](../00-scope.md)). Day: Sat 5 Dec. This phase lets a supervisor post a circular, HR publish it, and candidates apply from the job page or by email. Staff then see every application in one dashboard.

Design PNGs for each card: [design §9](../../design/00-design-implementation.md). Status labels: [design §6](../../design/00-design-implementation.md).

## 1. Modules added

| Module (`apps/api/src/modules/`) | Owns tables | Purpose |
|---|---|---|
| `circulars` | `circulars`, `circular_assignments` (assignments UI in P3) | Create, submit, approve/edit/return, publish, close; share text |
| `public-jobs` | — (reads `circulars`) | Public job list and job page, no login |
| `candidates` | `candidates`, `candidate_consents` | Find-or-create by email, NID encryption + blind index, consent history, anonymisation (P5) |
| `applications` | `applications`, `application_status_history` | Submit (public), list/tree/detail, hold/withdraw, CSV export, **the only place that changes application status** (`transition()`) |
| `leads` | `leads`, `lead_attachments` | Gmail intake, auto-reply, convert, ignore, "send apply link to …" |
| `saved-views` | `saved_views` | Per-user named filters for any list page |

Every module follows the module anatomy in [P1/04](../phase-1-foundation/04-backend-structure.md) (routes → controller → service → shared Zod schemas).

## 2. Circular

**Who:** a supervisor (department-scoped `circular.create`) or HR creates it. HR approves (`circular.approve`), and Q20 says HR may edit before approving.

**Form:** the circular is the published `circular` form ([P1/07](../phase-1-foundation/07-form-builder.md)). Fields with a `system_key` go into real columns; everything else stays in the circular's form submission and is shown on the job page.

| System key → column | Field type | Required |
|---|---|---|
| `circular.title` → `title` | TEXT | ✓ |
| `circular.department` → `department_id` | SELECT (departments the user may create for) | ✓ |
| `circular.designation` → `designation_key` | TEXT (slug) | — |
| `circular.is_tech_role` → `is_tech_role` | CHECKBOX ("Tech role: needs tech review") | — |
| `circular.work_mode` → `work_mode` | RADIO On-site / Remote / Hybrid | ✓ |
| `circular.employment_type` → `employment_type` | RADIO Full-time / Part-time / Contractual / Internship | ✓ |
| `circular.vacancies` → `vacancies` | NUMBER 1–500 | ✓ |
| `circular.salary_min`, `circular.salary_max`, `circular.show_salary` | CURRENCY, CURRENCY, CHECKBOX | — |
| `circular.deadline` → `deadline` | DATE (`min: today+1d`) | ✓ |
| `circular.office_location` → `office_location_id` | SELECT (office locations) | — (default location) |
| `circular.application_form` → `application_form_id` | SELECT (published APPLICATION forms) | — |

Seeded dynamic fields, which HR can change in the form editor: `qualifications` (TEXTAREA, one per line → bullets), `responsibilities` (TEXTAREA → bullets), `benefits` (TEXTAREA), `experience_years` (NUMBER), `about_team` (TEXTAREA).

**Rules**
1. `code` is generated on create as `CIR-<year>-<seq>` (per-year sequence, 3+ digits). The slug is `slugify(title)-<code lower>`, unique, and fixed once the circular is published.
2. The creator can edit in DRAFT or RETURNED. HR can edit in PENDING_APPROVAL (Q20: "approves or edits"). Edits after publishing are allowed for HR only and are audited. Department, application form and tech flag lock once the first application arrives.
3. Submit opens reminder `circular.approve` for every HR user; approve or return closes it ([P1/08 §7](../phase-1-foundation/08-notifications-templates.md)).
4. Approve = publish: `status = PUBLISHED`, `published_at`, `approved_by_id`. There is no separate "approved but not published" state; HR simply approves when the circular should go live.
5. Close happens by hand (HR or a supervisor of the department, with `circular.close`) or by the deadline job at 00:05 Dhaka the day after `deadline`. A closed circular takes no applications, but sorting and interviews continue. HR can reopen a closed circular by extending the deadline (audited).
6. **Share text:** "Copy for Facebook / LinkedIn / Bdjobs" renders the published share templates (`share.facebook`, `share.linkedin`, `share.bdjobs`, editable in the template editor) with the circular's variables and the job page URL. Auto-posting is backlog (Q48).

**Screens** (H-02): Circulars list (tabs Draft · Pending HR approval · Returned · Published · Closed), New/Edit circular, Circular detail with tabs Overview · Pipeline (counts per application status, click → filtered Applications) · Assignments (P3) · HR approval (banner with Approve / Edit / Return).

## 3. Public job pages (H-03)

| Page | Content |
|---|---|
| `/jobs` | Open positions (PUBLISHED, deadline ≥ today), search by position or department, cards: title, department, work mode and type chips, "Apply by", View |
| `/jobs/:slug` | Title, department · company · office area, cards **Required qualifications**, **Job responsibilities** (bullets from the textarea lines), **Key facts** (department, work mode, type, salary range if `show_salary`, apply by), sticky **Apply now** |
| `/jobs/:slug` (closed) | "This position is closed" card, link to all jobs, no apply button |

Server-rendered meta tags (title, description, Open Graph) come from a tiny Express route that injects them into `index.html` for `/jobs/:slug`. Shared Facebook links then show a proper preview without SSR for the whole app.

## 4. Applying (H-04)

**Form:** the circular's application form is chosen in this order: `circulars.application_form_id` → department variant `application.<deptcode>` → `application.default`. The published version is used and pinned on the submission.

| System key | Goes to | Notes |
|---|---|---|
| `candidate.full_name` | `candidates.full_name` | ✓ |
| `candidate.email` | `candidates.email` (citext) | ✓, identity |
| `candidate.phone` | `candidates.phone` (E.164) | ✓ |
| `candidate.father_name` | `candidates.father_name` | ✓ (needed for the appointment letter) |
| `candidate.address` | `candidates.address` | ✓ |
| `candidate.nid` | `candidates.nid_enc` + `nid_hash` + `nid_last4` | ✓, **sensitive** (never in answers or exports) |
| `application.expected_salary` | `applications.expected_salary` | ✓ |
| `application.cv` | `applications.cv_file_id` | FILE, PDF/DOC/DOCX ≤ 20 MB, ✓ |
| `candidate.whatsapp_consent` | `candidates.whatsapp_consent` + consent row | CHECKBOX, unchecked by default |

Education and experience are seeded as normal fields (`education` TEXTAREA, `experience` TEXTAREA, `experience_years` NUMBER). Admin can add more, for example "Can join within 30 days" (Q21).

**Rules**
1. Applications are accepted only for PUBLISHED circulars until 23:59 Dhaka on the deadline. Otherwise the API returns `INVALID_STATE` and the page shows "closed".
2. **Duplicates:** the same email on the same circular returns `409 CONFLICT` with `details[0].reason = "ALREADY_APPLIED"`. The page shows "You have already applied for this position", and SAF re-sends the status link **to that email**, never in the response. The same NID with a different email is allowed but flagged on the application ("Same NID as …") for HR.
3. The candidate row is found or created by email, and contact fields are updated to the latest values. Earlier applications keep their own answers.
4. In one transaction: candidate upsert, form submission (sensitive split), application (APPLIED), status history, consent row (if given), status token (`APPLICATION_STATUS`, unlimited uses, `hiring.status_link_days` = 180 days), lead link (see §5), audit, and outbox `application.received`.
5. Rate limit: 5 submissions per IP per 10 minutes on `/public/*/applications`; uploads go through `/public/files` with an upload token issued by the form GET.

**Status page** (`/status/:token`): steps Applied → Review → Interview → Final interview → Decision, showing only the current step. No internal notes, sorter names or feedback. A rejection is shown, as the polite generic text, **only after the rejection email has been sent**; until then the page says "Under review". While the application can still be edited (status APPLIED and no sorter has marked it), the page has "Edit my application" (same form version, revision++).

## 5. Email intake (H-05)

`jobs@` is polled every `intake.poll_minutes` (5) by the `integrations` queue job `gmail.poll`. Gmail API, service account with domain-wide delegation (A5).

1. Query `in:inbox -label:saf-imported newer_than:7d`, newest first, at most 50 per run.
2. For each message: skip if `gmail_message_id` exists. Store the lead (from, subject, 2,000-character snippet, received time) and attachments as Files (PDF/DOC/DOCX/JPG/PNG ≤ 20 MB, type from magic bytes). The first PDF/DOC(X) is marked `is_cv`.
3. **Circular guess:** a `CIR-YYYY-NNN` code in the subject, else the best trigram match of the subject against PUBLISHED titles with similarity ≥ 0.4, else none.
4. **Candidate match** by sender email (citext).
5. **Auto-reply** (`lead.received`, from `hr@`, in the same thread) with the apply link `/a/:token` (`APPLY_FROM_LEAD`, 14 days, one use). It is **skipped** when:
   - the sender is in `intake.portal_senders` (job-portal forwards). These leads stay NEW for HR, who can use "Send apply link to …" with the candidate's real email;
   - the sender is our own domain, `mailer-daemon`, or `no-reply`;
   - the message has `Auto-Submitted` or `List-Id` headers (prevents mail loops);
   - the same sender got an auto-reply in the last 24 h;
   - the Gmail thread already has a lead, meaning it is a reply to us. It is stored as a new lead linked by `gmail_thread_id` so HR sees it, but no reply is sent.
6. Label the Gmail message `saf-imported`, then record an `integration_sync_runs` row. A failure alerts the Admin (`integration.failed`).

**Apply from email** (`/a/:token`): the same application form, prefilled with name and email from the lead and the CV pre-attached (keep or replace). If the lead has no circular, a "Position" select of open circulars is shown first. On submit the lead becomes `CONVERTED` and `applications.source = EMAIL`. A web-form application whose email matches an open lead from the last 30 days (same or no circular) also converts that lead.

**Email leads screen** (`/app/leads`, `lead.view`): table with sender, subject, received, CV, circular guess, status (New · Auto-replied · Converted to application · Ignored). The row drawer shows the email and attachments. Actions: change circular, Send apply link to …, Ignore (reason).

## 6. Applications dashboard and detail (H-06)

**Visibility** is applied as query filters ([P1/02 §5](../phase-1-foundation/02-roles-permissions.md)): HR and CEO see all; a supervisor sees their departments; sorters see circulars where they are assigned `CV_SORTER`; interviewers and tech reviewers see only applications they have an interview with (from the interview stage on).

**List** (`/app/applications`), matching *Applications dashboard.png*:
- Left: tree **All circulars → department → circular** with counts (only visible rows counted).
- Status chips with counts for the current tree node.
- Search box for name, email or phone (trigram, ≥ 2 characters).
- **More filters** come from the circular's application form: non-sensitive SELECT, RADIO, CHECKBOX, NUMBER, CURRENCY and DATE fields (e.g. "Can join within 30 days = Yes"). Active filters show as pills.
- **Saved view** select (save current filters, rename, delete, set default).
- Table columns: candidate (name, email · phone), source, applied, expected salary, status badge with sub-line, sorter.
- Bulk bar after selecting rows: **Move to on hold** (reason) and **Export CSV**.
- Page size 10 (25/50 selectable).

**Detail** (`/app/applications/:id`): header card with initials avatar, name, contact, source · applied date · circular, status badge, and actions allowed for this user and status (Put on hold / Release hold, Open shortlist, Withdraw, Reopen in P4). Tabs:

| Tab | Content |
|---|---|
| Application | `ReadOnlySubmission` with "Filled with <form> v<n> · read only"; NID shown masked with **Reveal** (HR only, audited) |
| CV | Inline PDF viewer (signed link) + Download; DOC/DOCX download only |
| Interviews | Interviews by round, status, time, panel (P3) |
| Feedback | One card per reviewer: verdict, ratings, reasoning (P3) |
| Messages | Notifications sent to this candidate: event, channel, status, time; click opens the rendered message |
| History | Status history + audit entries as the History timeline |

**CSV export** (`application.view` + HR/CEO only): queued `documents:export.csv`, then a signed link in the user's inbox. Columns: code, circular, name, email, phone, status, applied, expected salary, source, then all non-sensitive answers by field label. NID and sensitive fields are never exported. The export is audited with its filter.

**Hold:** `Move to on hold` / `Put on hold` (reason required) works from APPLIED or SHORTLIST_PENDING (the latter takes it out of its submitted batch, so approval skips it). Release returns it to APPLIED.

## 7. Global settings used in this phase

| Key | Default | Used by |
|---|---|---|
| `hiring.status_link_days` | 180 | status token expiry |
| `hiring.apply_rate_limit` | 5 per 10 min per IP | public submit |
| `intake.mailbox` | `jobs@<domain>` | Gmail poll |
| `intake.poll_minutes` | 5 | job scheduler |
| `intake.portal_senders` | `[]` (HR adds e.g. Bdjobs sender) | auto-reply skip |
| `intake.autoreply_cooldown_hours` | 24 | auto-reply skip |
| `company.jobs_base_url` | `https://saf.<domain>/jobs` | share text, emails |

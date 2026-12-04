# D1 · P2 · 03 Database: Hiring Tables

Schema: [hiring.prisma](hiring.prisma) · extras: [hiring-extras.sql](hiring-extras.sql) · card H-01. Conventions as in [P1/06](../phase-1-foundation/06-database-core.md).

**Verified 3 Dec 2026:**
- The schema (core + hiring + interviews + selection) is valid on Prisma 6.19.
- The generated migration plus all extras applies on PostgreSQL 18: 49 tables, 163 indexes, 42 CHECK/EXCLUDE constraints.
- These behaviours were tested and hold: published circular needs an approver, the code format, one editable shortlist per circular, return needs a comment, rejected needs a stage, one application per person per circular, slot overlap blocked (adjacent slots allowed, cancelled slots ignored), online slot needs an `https` link, the CEO decision combinations, and a CEO reject needs a note.

## 1. ERD (hiring part)

```mermaid
erDiagram
  departments ||--o{ circulars : "posts"
  office_locations |o--o{ circulars : "default interview place"
  form_definitions |o--o{ circulars : "application form"
  form_submissions |o--|| circulars : "circular answers"
  users ||--o{ circulars : "created / approved / closed by"
  circulars ||--o{ circular_assignments : "sorters, interviewers, tech reviewers"
  users ||--o{ circular_assignments : "assigned"
  circulars ||--o{ applications : receives
  candidates ||--o{ applications : submits
  form_submissions ||--|| applications : "answers (pinned version)"
  files |o--o{ applications : "CV"
  applications ||--o{ application_status_history : "status changes"
  candidates ||--o{ candidate_consents : "consent history"
  circulars ||--o{ shortlists : "sorting batches"
  shortlists ||--o{ shortlist_items : decisions
  applications ||--o{ shortlist_items : "sorted in"
  circulars |o--o{ leads : "guessed circular"
  candidates |o--o{ leads : "matched sender"
  leads |o--o| applications : "converted to"
  leads ||--o{ lead_attachments : has
  files ||--o{ lead_attachments : stored
  users ||--o{ saved_views : owns
  candidates |o--o{ notifications : "recipient"
```

## 2. Table notes

| Table | Key points |
|---|---|
| `circulars` | Columns are the circular form's system fields; free text lives in the linked submission. `version` for optimistic edits. `deadline` is a Dhaka calendar date |
| `circular_assignments` | Soft removal (`removed_at`) so old feedback still shows who was assigned. Partial unique: one active row per (circular, user, role) |
| `candidates` | Identity = email (citext unique). NID: `nid_enc` (AES-256-GCM), `nid_hash` (HMAC blind index, for the "same NID" flag), `nid_last4` (masked display). Anonymised in place (P5) |
| `candidate_consents` | Append-only history; `candidates.whatsapp_consent` is the current value that dispatch checks |
| `applications` | Unique (circular, candidate). Promoted columns (`expected_salary`, `cv_file_id`, status fields) for lists and filters; everything else in the submission. `rejection_action_id` points at the scheduled email, so detail can show "email scheduled 10 Dec, 9:00 AM" with Hold/Cancel |
| `application_status_history` | Written only by `applications.service.transition()`, in the same transaction as the status update. BigInt id: high volume, never referenced |
| `shortlists` / `shortlist_items` | One batch = one approval. Partial unique: one editable (DRAFT/RETURNED) batch per circular; submitted batches can wait while the next draft fills. Item `note` required for NOT_SHORTLIST and HOLD |
| `leads` / `lead_attachments` | `gmail_message_id` unique makes polling idempotent. `application_id` unique: one lead converts once |
| `saved_views` | `filters` is a JSON object, validated against the page's filter schema on save and on load (unknown keys dropped) |

## 3. Indexes and why

| Index | Serves |
|---|---|
| `applications (circular_id, status)` | Dashboard chips and lists per circular, pipeline counts |
| `applications (status, status_changed_at)` | "Waiting since" tasks, reminders, reports |
| `ix_applications_to_sort` (partial, status = APPLIED) | Sorting queue |
| `ix_candidates_*_trgm` (GIN) | Search by name/email/phone; global search (P5) |
| `ix_circulars_title_trgm` | Lead circular guess, global search |
| `ix_circulars_published_deadline` (partial) | Nightly close job |
| `leads (status, received_at desc)`, `ix_leads_open` | Leads screen, HR "new leads" count |
| `form_submissions` GIN `answers jsonb_path_ops` (core) | "More filters" equality on dynamic answers (`answers @> '{"can_join_30": true}'`) |

## 4. Main queries

```sql
-- Tree counts for the dashboard (visibility filter added by the service)
SELECT c.department_id, c.id AS circular_id, c.title, count(a.id) AS n
FROM circulars c LEFT JOIN applications a ON a.circular_id = c.id
WHERE c.status IN ('PUBLISHED','CLOSED') AND c.department_id = ANY($visible_depts)
GROUP BY c.department_id, c.id, c.title;

-- Chip counts for one circular
SELECT status, count(*) FROM applications WHERE circular_id = $1 GROUP BY status;

-- List with a dynamic filter and search
SELECT a.*, cand.full_name, cand.email, cand.phone
FROM applications a
JOIN candidates cand ON cand.id = a.candidate_id
JOIN form_submissions s ON s.id = a.submission_id
WHERE a.circular_id = $1
  AND ($status IS NULL OR a.status = $status)
  AND s.answers @> $answers_eq::jsonb                       -- equality filters
  AND ($min_years IS NULL OR (s.answers->>'experience_years')::numeric >= $min_years)
  AND ($q IS NULL OR cand.full_name % $q OR cand.email::text ILIKE $q || '%' OR cand.phone LIKE '%' || $q || '%')
ORDER BY a.applied_at DESC
LIMIT $page_size OFFSET $offset;
```

Range filters on JSONB are not indexed. They always run inside one circular, which at the expected volume (≈ 2,000 applications/month across all circulars) is a few hundred rows at most.

## 5. Prisma notes

- `uuid(7)` is generated by Prisma Client, not by the database. Raw SQL inserts (seeds, tests) must supply ids; on PostgreSQL 18 use `uuidv7()`.
- `transition()` uses `updateMany({ where: { id, status: from, version }, data: { status: to, version: { increment: 1 } } })`. `count = 0` maps to `INVALID_STATE` (wrong status) or `CONFLICT` (stale version) after one re-read.
- Back-relations needed by these tables are already added to [core.prisma](../phase-1-foundation/schema/core.prisma) (marked "D1 P2–P4"). In the repo, H-01 copies `hiring.prisma` and `hiring-extras.sql` into `apps/api/prisma/`.

## 6. Retention

- Rejected or withdrawn applications older than `retention.candidate_months` (12) are anonymised by the P5 job:
  - candidate name → "Anonymised", email → `anon+<id>@invalid`; phone, address, father's name, NID cleared;
  - answers of the submission replaced by `{}`; CV and lead files soft-deleted and removed from MinIO.
  - Counts, statuses and history rows stay, so reports still add up.
- A candidate with any application newer than the cut-off, or any non-final status, is not anonymised.

## Implementation note (H-01, built 4 Dec 2026)

The migration lives in `apps/api/prisma/schema/migrations/20261204000000_r1_hiring` (generated) and `…000100_r1_hiring_extras`. Two differences from the files in this folder: the three plain-column trigram indexes (`ix_candidates_name_trgm`, `ix_candidates_phone_trgm`, `ix_circulars_title_trgm`) are declared in `hiring.prisma` (`type: Gin`, `ops: raw("gin_trgm_ops")`) so that `prisma migrate diff` stays clean, and relations to models of later cards (interviews, offers, employees) carry the `//@later` marker until their card adds the model. The email trigram index is an expression index and stays in the extras file.

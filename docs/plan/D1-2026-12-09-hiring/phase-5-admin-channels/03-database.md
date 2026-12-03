# D1 · P5 · 03 Database: No New Tables

Phase 5 only adds screens and channels on top of existing tables:

| Feature | Tables used |
|---|---|
| Form editor | `form_definitions`, `form_versions`, `form_fields` (core) |
| Template editor | `message_templates`, `message_template_versions` (core) |
| Rules matrix | `notification_events`, `notification_rules` (core) |
| Scheduled actions, delivery log | `scheduled_actions`, `notifications`, `notification_attempts` (core) |
| Telegram / WhatsApp | `integration_credentials`, `integration_sync_runs`, `user_channel_links`, `action_tokens` (TELEGRAM_LINK), `candidate_consents` (STOP) |
| My Tasks | `reminders` |
| Audit / history | `audit_logs`, `application_status_history` |
| Global search | `candidates`, `circulars` (+ trigram indexes from P2) |
| Anonymisation | `candidates`, `form_submissions`, `files`, `leads`, `notifications` |

## Queries

```sql
-- My Tasks
SELECT kind, entity_type, entity_id, title, action_url, due_from, remind_count, escalated_at
FROM reminders
WHERE recipient_user_id = $me AND status = 'ACTIVE'
ORDER BY kind, due_from;

-- Header count
SELECT count(*) FROM reminders WHERE recipient_user_id = $me AND status = 'ACTIVE';

-- Global search: candidates the user may see (visibility filter = same as the applications list)
SELECT a.id AS application_id, c.full_name, c.email, ci.title, a.status,
       greatest(similarity(c.full_name, $q), similarity(c.email::text, $q)) AS score
FROM candidates c
JOIN applications a ON a.candidate_id = c.id
JOIN circulars ci ON ci.id = a.circular_id
WHERE (c.full_name % $q OR c.email::text ILIKE $q || '%' OR c.phone LIKE '%' || $q || '%')
  AND c.anonymized_at IS NULL
  AND <visibility predicate>
ORDER BY score DESC, a.applied_at DESC
LIMIT 5;

-- Anonymisation candidates
SELECT c.id FROM candidates c
WHERE c.anonymized_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM applications a WHERE a.candidate_id = c.id
      AND (a.status NOT IN ('REJECTED','WITHDRAWN') OR a.status_changed_at > now() - make_interval(months => $months)))
LIMIT 200;
```

`pg_trgm.similarity_threshold` stays at its default of 0.3 for `%`. Search sets it per transaction (`SET LOCAL pg_trgm.similarity_threshold = 0.25`) because short names need a looser match.

## Seed data finalised in this phase

`prisma/seed/` (run by F-03; content finalised in H-25 with HR):
- `events.js`: every D1 event from P2–P4 `05-notifications.md`, with variable schema, sample data and default rules matching those tables.
- `templates/*.hbs`: one per event × channel with developer wording, plus `layout.email` and the share-text templates.
- `forms/*.json`: `circular`, `application.default`, `interview_feedback`, `tech_review`.
- `settings.js`: every key listed in the phase `02-modules.md` files.

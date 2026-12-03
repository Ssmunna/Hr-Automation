# D1 · P4 · 03 Database: CEO Decisions

Schema: [selection.prisma](selection.prisma) · extras: [selection-extras.sql](selection-extras.sql) · card H-14 (H-16 reuses it).

Rejection emails need no new table:
- the delay lives in `scheduled_actions` (type `rejection.send`);
- the stage, internal reason and action id live on `applications` (`rejection_stage`, `rejection_reason`, `rejected_at`, `rejection_action_id`);
- what was sent lives in `notifications`.

## 1. `ceo_decisions`

| Column | Notes |
|---|---|
| `kind` | INTERVIEW_CHOICE (after SOME_LIKE) or FINAL (after the final interview) |
| `outcome` | `ck_ceo_decision_outcome`: INTERVIEW_CHOICE → TAKE_INTERVIEW / REJECT; FINAL → SELECT / REJECT |
| `note` | Required for REJECT (`ck_ceo_decision_reject_note`, ≥ 5 characters). Internal; never in candidate templates |
| `decided_by_id`, `on_behalf_of_user_id` | Delegate support (Q44): `decided_by_id` = who clicked, `on_behalf_of_user_id` = CEO |
| `superseded_at` | Set when HR reopens the application; the partial unique `ux_ceo_decisions_live` then allows a new decision of the same kind |

History stays complete: a reopened and re-decided application has two rows of the same kind, and the older one is superseded.

## 2. Queries

```sql
-- Decisions inbox
SELECT a.id, a.status, a.status_changed_at, c.full_name, ci.title
FROM applications a
JOIN candidates c ON c.id = a.candidate_id
JOIN circulars ci ON ci.id = a.circular_id
WHERE a.status IN ('CEO_CHOICE_PENDING','CEO_DECISION_PENDING')
ORDER BY a.status_changed_at;                       -- ix_applications_waiting_ceo

-- "email scheduled …" line on application detail
SELECT sa.status, sa.run_at, sa.hold_reason
FROM scheduled_actions sa WHERE sa.id = $rejection_action_id;

-- Was the rejection already told to the candidate? (reopen guard, status page)
SELECT EXISTS (
  SELECT 1 FROM notifications n
  WHERE n.entity_type = 'Application' AND n.entity_id = $id
    AND n.event_key = 'rejection.' || lower($stage) AND n.status IN ('SENT','DELIVERED','READ')
);
```

## 3. Reporting views (read-only, for HR later)

```sql
CREATE VIEW v_hiring_funnel AS
SELECT ci.id AS circular_id, ci.title,
       count(*)                                              AS applied,
       count(*) FILTER (WHERE h.reached_interview)           AS interviewed,
       count(*) FILTER (WHERE h.reached_final)               AS final_interviewed,
       count(*) FILTER (WHERE a.status = 'SELECTED')         AS selected,
       count(*) FILTER (WHERE a.status = 'REJECTED')         AS rejected
FROM applications a
JOIN circulars ci ON ci.id = a.circular_id
LEFT JOIN LATERAL (
  SELECT bool_or(to_status = 'INTERVIEW_BOOKED') AS reached_interview,
         bool_or(to_status = 'FINAL_BOOKED')     AS reached_final
  FROM application_status_history WHERE application_id = a.id
) h ON true
GROUP BY ci.id, ci.title;
```

This view goes in the P4 extras migration. A report screen is not in D1; the view lets Munna answer "how many reached the final interview" with plain SQL in the meantime.

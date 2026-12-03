# D1 · P3 · 03 Database: Interviews

Schema: [interviews.prisma](interviews.prisma) · extras: [interviews-extras.sql](interviews-extras.sql) · card H-10. Shortlists and assignments are in P2's [hiring.prisma](../phase-2-circular-intake/hiring.prisma).

Verified on 3 Dec 2026 together with P2 (see [P2/03](../phase-2-circular-intake/03-database.md)):
- overlapping slots for one owner are rejected by the exclusion constraint;
- back-to-back slots are allowed (`[)` ranges);
- cancelled slots don't block;
- an online slot without an `https` link is rejected.

## 1. ERD

```mermaid
erDiagram
  users ||--o{ interview_slots : owns
  office_locations |o--o{ interview_slots : "on-site place"
  circulars |o--o{ interview_slots : "limited to"
  applications ||--o{ interview_invitations : "booking links (per round)"
  interview_invitations ||--o{ interviews : "booked through"
  interview_slots ||--o{ interviews : "booked as (live: one)"
  applications ||--o{ interviews : has
  interviews |o--o| interviews : "replaces (reschedule)"
  interviews ||--o{ interview_panel_members : "expected reviewers"
  users ||--o{ interview_panel_members : sits
  interviews ||--o{ interview_feedback : receives
  users ||--o{ interview_feedback : gives
  form_submissions ||--|| interview_feedback : "structured answers"
```

## 2. Integrity rules and where they live

| Rule | Enforced by |
|---|---|
| An owner's slots never overlap | `ex_interview_slots_owner_overlap` (GiST exclusion on `tstzrange`, `WHERE status <> 'CANCELLED'`) |
| A slot carries one live interview | `ux_interviews_slot_live` partial unique + the atomic `UPDATE … WHERE status='OPEN'` |
| One booked interview per application per round | `ux_interviews_application_round_booked` |
| One open/booked invitation per application per round | `ux_invitations_active` |
| On-site needs a location, online needs an https link | `ck_slot_place` |
| Slot ≤ 4 h, end after start | `ck_slot_time` |
| Cancel/reschedule needs a reason | `ck_interview_cancel` |
| Routing only on FIRST round, outcome and time together | `ck_interview_routed` |
| One feedback per reviewer per interview | unique `(interview_id, reviewer_user_id)` |
| Excusing a reviewer needs a reason and an actor | `ck_panel_excused` |
| Feedback reasoning ≥ 10 characters | `ck_feedback_reasoning` (also in the form schema) |

## 3. Main queries

```sql
-- Candidate booking page (FIRST round)
SELECT s.*
FROM interview_slots s
JOIN circular_assignments ca
  ON ca.user_id = s.owner_user_id AND ca.circular_id = $circular AND ca.role = 'INTERVIEWER' AND ca.removed_at IS NULL
WHERE s.status = 'OPEN' AND s.round = 'FIRST'
  AND (s.circular_id IS NULL OR s.circular_id = $circular)
  AND s.starts_at >= now() + make_interval(hours => $min_lead)
  AND s.starts_at <= $invitation_expires_at
ORDER BY s.starts_at;

-- Expected reviewers and likes for routing (inside the locked transaction)
SELECT count(*) FILTER (WHERE pm.excused_at IS NULL)                         AS expected,
       count(f.id) FILTER (WHERE pm.excused_at IS NULL)                      AS submitted,
       count(f.id) FILTER (WHERE pm.excused_at IS NULL AND f.verdict='LIKE') AS likes
FROM interview_panel_members pm
LEFT JOIN interview_feedback f ON f.interview_id = pm.interview_id AND f.reviewer_user_id = pm.user_id
WHERE pm.interview_id = $1;

-- "Needs feedback" tab for a reviewer
SELECT i.* FROM interviews i
JOIN interview_panel_members pm ON pm.interview_id = i.id AND pm.user_id = $me AND pm.excused_at IS NULL
LEFT JOIN interview_feedback f ON f.interview_id = i.id AND f.reviewer_user_id = $me
WHERE i.status IN ('BOOKED','COMPLETED') AND i.starts_at <= now() AND f.id IS NULL AND i.round = 'FIRST';
```

## 4. Times

- All instants are `timestamptz`. The web app shows them in Asia/Dhaka with "Dhaka time". A slot's date and time entered in the drawer are converted from Dhaka to UTC on the server (`lib/time.js` `fromDhaka(date, time)`), never in the browser.
- Weekly repeat adds 7 calendar days in Dhaka local time. Bangladesh has no DST, so this is plain arithmetic, but the helper still works in local time.
- `.ics` files use UTC (`DTSTART:20261208T050000Z`) with `UID:<interview id>@saf` and `SEQUENCE:0`. A reschedule creates a new interview, so it gets a new UID; the old UID is sent with `METHOD:CANCEL` and `SEQUENCE:1`, which is also what a plain cancellation sends.

## 5. Prisma notes

- The exclusion constraint violation surfaces as Prisma error `P2004`/raw `23P01`. `lib/errors.js` maps SQLSTATE `23P01` → `CONFLICT` with `details.reason = "SLOT_OVERLAP"`.
- Booking uses `prisma.$transaction(async (tx) => …, { isolationLevel: 'ReadCommitted' })` with `$queryRaw` `SELECT … FOR UPDATE` on the invitation. The slot claim is a conditional `updateMany`, so no serializable isolation is needed.

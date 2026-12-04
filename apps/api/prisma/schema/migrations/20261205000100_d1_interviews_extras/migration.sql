-- =============================================================================
-- SAF · migrations/<ts>_d1_interviews_extras/migration.sql  (D1 · Phase 3, card H-10)
-- Slot overlap exclusion, "one live booking" uniques, CHECKs, work-queue indexes.
-- Needs btree_gist (enabled in base.prisma).
-- =============================================================================

-- ---------- 1. No overlapping slots per owner (H-10 "done when") ------------
ALTER TABLE interview_slots ADD CONSTRAINT ex_interview_slots_owner_overlap
  EXCLUDE USING gist (owner_user_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
  WHERE (status <> 'CANCELLED');

-- ---------- 2. Booking uniques ----------------------------------------------

-- A slot carries at most one live interview. Cancelled/rescheduled rows free it.
CREATE UNIQUE INDEX ux_interviews_slot_live
  ON interviews (slot_id) WHERE status IN ('BOOKED', 'COMPLETED', 'NO_SHOW');

-- An application has at most one booked interview per round.
CREATE UNIQUE INDEX ux_interviews_application_round_booked
  ON interviews (application_id, round) WHERE status = 'BOOKED';

-- One open or booked invitation per application per round.
CREATE UNIQUE INDEX ux_invitations_active
  ON interview_invitations (application_id, round) WHERE status IN ('OPEN', 'BOOKED');

-- ---------- 3. Work-queue indexes -------------------------------------------

-- Hourly job: invited, not booked, no reminder yet.
CREATE INDEX ix_invitations_unbooked
  ON interview_invitations (invited_at) WHERE status = 'OPEN' AND reminder_sent_at IS NULL;

-- Upcoming-interview reminders and the "interview.complete" safety sweep.
CREATE INDEX ix_interviews_booked_start
  ON interviews (starts_at) WHERE status = 'BOOKED';

-- Candidate booking page: open future slots per round.
CREATE INDEX ix_interview_slots_open
  ON interview_slots (round, starts_at) WHERE status = 'OPEN';

-- ---------- 4. CHECK constraints --------------------------------------------

ALTER TABLE interview_slots ADD CONSTRAINT ck_slot_time CHECK (
  ends_at > starts_at AND ends_at - starts_at <= interval '4 hours'
);
ALTER TABLE interview_slots ADD CONSTRAINT ck_slot_place CHECK (
  (mode = 'ON_SITE' AND office_location_id IS NOT NULL)
  OR (mode = 'ONLINE' AND meeting_url IS NOT NULL AND meeting_url ~ '^https://')
);

ALTER TABLE interviews ADD CONSTRAINT ck_interview_time CHECK (ends_at > starts_at);
ALTER TABLE interviews ADD CONSTRAINT ck_interview_cancel CHECK (
  status NOT IN ('CANCELLED', 'RESCHEDULED') OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL)
);
ALTER TABLE interviews ADD CONSTRAINT ck_interview_no_show CHECK (
  status <> 'NO_SHOW' OR no_show_at IS NOT NULL
);
ALTER TABLE interviews ADD CONSTRAINT ck_interview_routed CHECK (
  (routing_outcome IS NULL) = (routed_at IS NULL) AND (routing_outcome IS NULL OR round = 'FIRST')
);

ALTER TABLE interview_invitations ADD CONSTRAINT ck_invitation_window CHECK (expires_at > invited_at);

ALTER TABLE interview_panel_members ADD CONSTRAINT ck_panel_excused CHECK (
  excused_at IS NULL OR (excused_reason IS NOT NULL AND excused_by_id IS NOT NULL)
);

ALTER TABLE interview_feedback ADD CONSTRAINT ck_feedback_reasoning CHECK (char_length(reasoning) >= 10);

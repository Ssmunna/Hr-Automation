-- =============================================================================
-- SAF · migrations/<ts>_d1_selection_extras/migration.sql  (D1 · Phase 4, card H-14)
-- =============================================================================

ALTER TABLE ceo_decisions ADD CONSTRAINT ck_ceo_decision_outcome CHECK (
  (kind = 'INTERVIEW_CHOICE' AND outcome IN ('TAKE_INTERVIEW', 'REJECT'))
  OR (kind = 'FINAL' AND outcome IN ('SELECT', 'REJECT'))
);

ALTER TABLE ceo_decisions ADD CONSTRAINT ck_ceo_decision_reject_note CHECK (
  outcome <> 'REJECT' OR (note IS NOT NULL AND char_length(note) >= 5)
);

-- One live (not superseded) decision of each kind per application; a second
-- click → unique violation → INVALID_STATE. Reopening supersedes old decisions.
CREATE UNIQUE INDEX ux_ceo_decisions_live
  ON ceo_decisions (application_id, kind) WHERE superseded_at IS NULL;

-- CEO decision screens list what is waiting, oldest first.
CREATE INDEX ix_applications_waiting_ceo
  ON applications (status_changed_at) WHERE status IN ('CEO_CHOICE_PENDING', 'CEO_DECISION_PENDING');

-- Read-only funnel per circular (03-database §3). No screen in D1.
CREATE VIEW v_hiring_funnel AS
SELECT ci.id AS circular_id, ci.title,
       count(*)                                      AS applied,
       count(*) FILTER (WHERE h.reached_interview)   AS interviewed,
       count(*) FILTER (WHERE h.reached_final)       AS final_interviewed,
       count(*) FILTER (WHERE a.status = 'SELECTED') AS selected,
       count(*) FILTER (WHERE a.status = 'REJECTED') AS rejected
FROM applications a
JOIN circulars ci ON ci.id = a.circular_id
LEFT JOIN LATERAL (
  SELECT bool_or(to_status = 'INTERVIEW_BOOKED') AS reached_interview,
         bool_or(to_status = 'FINAL_BOOKED')     AS reached_final
  FROM application_status_history WHERE application_id = a.id
) h ON true
GROUP BY ci.id, ci.title;

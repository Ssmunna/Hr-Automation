-- =============================================================================
-- SAF · migrations/<ts>_d2_onboarding_extras/migration.sql  (D2 · Phase 1, card O-01)
-- Salary period exclusion, partial uniques, CHECKs, employee code sequence,
-- frozen sent letters.
-- =============================================================================

-- ---------- 1. Salary structures never overlap per employee (O-01 "done when")
ALTER TABLE salary_structures ADD CONSTRAINT ex_salary_structures_no_overlap
  EXCLUDE USING gist (employee_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&);
ALTER TABLE salary_structures ADD CONSTRAINT ck_structure_period CHECK (effective_to IS NULL OR effective_to >= effective_from);

-- ---------- 2. Partial uniques ----------------------------------------------
-- One live offer per application (declined/expired/cancelled ones stay as history).
CREATE UNIQUE INDEX ux_offers_live ON offers (application_id)
  WHERE status NOT IN ('DECLINED', 'EXPIRED', 'CANCELLED');
-- One active bank account per employee.
CREATE UNIQUE INDEX ux_bank_accounts_active ON employee_bank_accounts (employee_id) WHERE is_active;
-- One open ID card request per employee.
CREATE UNIQUE INDEX ux_id_cards_open ON id_card_requests (employee_id) WHERE status <> 'DONE';

-- Work queues
CREATE INDEX ix_offers_waiting_response ON offers (response_deadline) WHERE status = 'SENT';
CREATE INDEX ix_employees_to_activate ON employees (joining_date) WHERE status = 'PRE_JOINING';
CREATE INDEX ix_enrollments_to_review ON enrollments (submitted_at) WHERE status = 'SUBMITTED';
CREATE INDEX ix_employees_name_trgm ON employees USING gin (full_name gin_trgm_ops);

-- ---------- 3. Employee codes -----------------------------------------------
-- SS-0001 …; staff import (D2 P2) moves the sequence past the highest imported code:
--   SELECT setval('employee_code_seq', (SELECT max(substring(code from 4)::int) FROM employees));
CREATE SEQUENCE employee_code_seq START 1;

-- ---------- 4. CHECK constraints --------------------------------------------
ALTER TABLE employees ADD CONSTRAINT ck_employee_code CHECK (code ~ '^SS-[0-9]{4,}$');
ALTER TABLE employees ADD CONSTRAINT ck_employee_blood CHECK (blood_group IS NULL OR blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-'));
ALTER TABLE employees ADD CONSTRAINT ck_employee_separated CHECK (status <> 'SEPARATED' OR separation_date IS NOT NULL);
ALTER TABLE employees ADD CONSTRAINT ck_employee_phone CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$');

ALTER TABLE offers ADD CONSTRAINT ck_offer_totals CHECK (
  earnings_total >= 0 AND deductions_total >= 0 AND total_monthly = earnings_total - deductions_total
);
ALTER TABLE offers ADD CONSTRAINT ck_offer_training CHECK (
  NOT training_required OR (training_from IS NOT NULL AND training_to IS NOT NULL AND training_to >= training_from)
);
ALTER TABLE offers ADD CONSTRAINT ck_offer_overtime CHECK (
  NOT overtime_eligible OR (overtime_max_hours IS NOT NULL AND overtime_max_hours BETWEEN 1 AND 200)
);
ALTER TABLE offers ADD CONSTRAINT ck_offer_sent CHECK (
  status NOT IN ('SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED') OR (sent_at IS NOT NULL AND response_deadline IS NOT NULL)
);
ALTER TABLE offers ADD CONSTRAINT ck_offer_cancelled CHECK (status <> 'CANCELLED' OR cancel_reason IS NOT NULL);
ALTER TABLE offer_lines ADD CONSTRAINT ck_offer_line_amount CHECK (amount >= 0);
ALTER TABLE salary_structure_lines ADD CONSTRAINT ck_structure_line_amount CHECK (amount >= 0);

ALTER TABLE employee_bank_accounts ADD CONSTRAINT ck_bank_last4 CHECK (last4 ~ '^[0-9]{4}$');
ALTER TABLE enrollments ADD CONSTRAINT ck_enrollment_returned CHECK (status <> 'RETURNED' OR returned_reason IS NOT NULL);
ALTER TABLE enrollments ADD CONSTRAINT ck_enrollment_approved CHECK (status <> 'APPROVED' OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL));

-- ---------- 5. A sent appointment letter is a record: frozen ----------------
CREATE OR REPLACE FUNCTION saf_freeze_sent_letter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.sent_at IS NOT NULL AND (NEW.body_html IS DISTINCT FROM OLD.body_html OR NEW.subject IS DISTINCT FROM OLD.subject) THEN
    RAISE EXCEPTION 'appointment letter % was sent and cannot change', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tr_appointment_letters_frozen BEFORE UPDATE ON appointment_letters
  FOR EACH ROW EXECUTE FUNCTION saf_freeze_sent_letter();

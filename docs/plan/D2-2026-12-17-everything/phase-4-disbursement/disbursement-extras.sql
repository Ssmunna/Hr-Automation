-- =============================================================================
-- SAF · migrations/<ts>_d2_disbursement_extras/migration.sql  (D2 · Phase 4, card B-01)
-- =============================================================================

-- One active bank template.
CREATE UNIQUE INDEX ux_bank_templates_active ON bank_templates (is_active) WHERE is_active;

-- Work queues
CREATE INDEX ix_bank_sheets_pending ON bank_sheets (send_at) WHERE status IN ('GENERATED', 'PREVIEW_SENT', 'SCHEDULED');
CREATE INDEX ix_payslips_unsent ON payslips (scheduled_for) WHERE status IN ('GENERATED', 'SCHEDULED');

ALTER TABLE bank_templates ADD CONSTRAINT ck_bank_template_columns CHECK (jsonb_typeof(columns) = 'array' AND jsonb_array_length(columns) >= 2);

ALTER TABLE bank_sheets ADD CONSTRAINT ck_sheet_dates   CHECK (preview_at <= send_at);
ALTER TABLE bank_sheets ADD CONSTRAINT ck_sheet_sent    CHECK (status <> 'SENT' OR sent_at IS NOT NULL);
ALTER TABLE bank_sheets ADD CONSTRAINT ck_sheet_hold    CHECK (status <> 'ON_HOLD' OR hold_reason IS NOT NULL);
ALTER TABLE bank_sheets ADD CONSTRAINT ck_sheet_failed  CHECK (status <> 'FAILED' OR failed_reason IS NOT NULL);
ALTER TABLE bank_sheets ADD CONSTRAINT ck_sheet_total   CHECK (total_amount >= 0 AND total_amount = round(total_amount));

ALTER TABLE bank_sheet_rows ADD CONSTRAINT ck_row_amount   CHECK (amount = round(amount));
ALTER TABLE bank_sheet_rows ADD CONSTRAINT ck_row_included CHECK (
  (included AND exclude_reason IS NULL AND amount > 0) OR (NOT included AND exclude_reason IS NOT NULL)
);
ALTER TABLE bank_sheet_rows ADD CONSTRAINT ck_row_manual   CHECK (
  paid_manually_at IS NULL OR (NOT included AND paid_manually_by_id IS NOT NULL)
);

-- After the bank email is sent the sheet is a record: rows may only get the
-- "paid manually" marks (excluded people paid outside the bank).
CREATE OR REPLACE FUNCTION saf_guard_sent_sheet_rows() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM bank_sheets WHERE id = COALESCE(NEW.sheet_id, OLD.sheet_id);
  IF v_status = 'SENT' THEN
    IF TG_OP <> 'UPDATE' OR
       (NEW.included, NEW.amount, NEW.beneficiary_name, NEW.account_last4, NEW.branch, NEW.exclude_reason, NEW.row_no)
       IS DISTINCT FROM
       (OLD.included, OLD.amount, OLD.beneficiary_name, OLD.account_last4, OLD.branch, OLD.exclude_reason, OLD.row_no) THEN
      RAISE EXCEPTION 'bank sheet % was sent; rows are final', COALESCE(NEW.sheet_id, OLD.sheet_id) USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER tr_bank_sheet_rows_sent BEFORE INSERT OR UPDATE OR DELETE ON bank_sheet_rows
  FOR EACH ROW EXECUTE FUNCTION saf_guard_sent_sheet_rows();

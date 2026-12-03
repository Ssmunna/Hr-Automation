-- =============================================================================
-- SAF · migrations/<ts>_d2_payroll_extras/migration.sql  (D2 · Phase 2, card P-01;
-- lock triggers are card P-09 but live here so the schema lands in one piece)
-- =============================================================================

-- ---------- 1. Months are the 1st --------------------------------------------
ALTER TABLE data_imports          ADD CONSTRAINT ck_import_month     CHECK (month IS NULL OR extract(day FROM month) = 1);
ALTER TABLE attendance_summaries  ADD CONSTRAINT ck_attendance_month CHECK (extract(day FROM month) = 1);
ALTER TABLE kpi_entries           ADD CONSTRAINT ck_kpi_month        CHECK (extract(day FROM month) = 1);
ALTER TABLE revenue_share_entries ADD CONSTRAINT ck_revshare_month   CHECK (extract(day FROM month) = 1);
ALTER TABLE employee_tax_settings ADD CONSTRAINT ck_tax_month        CHECK (extract(day FROM effective_from) = 1);
ALTER TABLE salary_rule_versions  ADD CONSTRAINT ck_rule_month       CHECK (extract(day FROM effective_from) = 1);
ALTER TABLE payroll_runs          ADD CONSTRAINT ck_run_month        CHECK (extract(day FROM month) = 1);

-- ---------- 2. Partial uniques ----------------------------------------------
-- One live monthly run per month (P-01 "done when"); off-cycle runs may coexist (X-01).
CREATE UNIQUE INDEX ux_payroll_runs_monthly_live
  ON payroll_runs (month) WHERE type = 'MONTHLY' AND status <> 'CANCELLED';
-- One published version per rule type and effective month; one draft per rule type.
CREATE UNIQUE INDEX ux_rule_versions_published ON salary_rule_versions (rule_type, effective_from) WHERE status = 'PUBLISHED';
CREATE UNIQUE INDEX ux_rule_versions_draft     ON salary_rule_versions (rule_type) WHERE status = 'DRAFT';

-- Work queues
CREATE INDEX ix_payroll_flags_open ON payroll_flags (item_id) WHERE resolved_at IS NULL;
CREATE INDEX ix_payroll_lines_active ON payroll_lines (item_id) WHERE removed_at IS NULL;

-- ---------- 3. CHECK constraints --------------------------------------------
ALTER TABLE attendance_summaries ADD CONSTRAINT ck_attendance_values CHECK (
  present_days >= 0 AND late_days >= 0 AND paid_leave_days >= 0 AND unpaid_leave_days >= 0
  AND absent_days >= 0 AND overtime_hours >= 0
  AND present_days + paid_leave_days + unpaid_leave_days + absent_days <= 31
);
ALTER TABLE kpi_entries ADD CONSTRAINT ck_kpi_value  CHECK (kpi_percent >= 0 AND kpi_percent <= 1000);
ALTER TABLE kpi_entries ADD CONSTRAINT ck_kpi_manual CHECK (source <> 'MANUAL' OR (reason IS NOT NULL AND char_length(reason) >= 5));
ALTER TABLE revenue_share_entries ADD CONSTRAINT ck_revshare_amount CHECK (amount >= 0);
ALTER TABLE employee_tax_settings ADD CONSTRAINT ck_tax_amount CHECK (tds_monthly >= 0);

ALTER TABLE payroll_lines ADD CONSTRAINT ck_line_amount  CHECK (amount >= 0 AND amount = round(amount));
ALTER TABLE payroll_lines ADD CONSTRAINT ck_line_manual  CHECK (source NOT IN ('MANUAL_HR', 'MANUAL_CEO') OR (reason IS NOT NULL AND char_length(reason) >= 5));
ALTER TABLE payroll_lines ADD CONSTRAINT ck_line_removed CHECK (removed_at IS NULL OR (removed_reason IS NOT NULL AND removed_by_id IS NOT NULL));
ALTER TABLE payroll_lines ADD CONSTRAINT ck_line_period  CHECK (period_to IS NULL OR period_to >= period_from);
ALTER TABLE payroll_items ADD CONSTRAINT ck_item_net     CHECK (net = gross - deductions AND gross >= 0 AND deductions >= 0);
ALTER TABLE payroll_flags ADD CONSTRAINT ck_flag_resolved CHECK (resolved_at IS NULL OR (resolution IS NOT NULL AND resolved_by_id IS NOT NULL));
ALTER TABLE payroll_runs  ADD CONSTRAINT ck_run_approved CHECK (
  status NOT IN ('APPROVED', 'DISBURSING', 'COMPLETED') OR (approved_by_id IS NOT NULL AND approved_at IS NOT NULL)
);
ALTER TABLE payroll_runs  ADD CONSTRAINT ck_run_cancelled CHECK (status <> 'CANCELLED' OR cancel_reason IS NOT NULL);

-- ---------- 4. Lock after approval (P-09 "done when") -----------------------
CREATE OR REPLACE FUNCTION saf_run_is_locked(p_run uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT status IN ('APPROVED', 'DISBURSING', 'COMPLETED') FROM payroll_runs WHERE id = p_run
$$;

CREATE OR REPLACE FUNCTION saf_block_locked_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF saf_run_is_locked(COALESCE(NEW.run_id, OLD.run_id)) THEN
    RAISE EXCEPTION 'payroll run % is approved and locked', COALESCE(NEW.run_id, OLD.run_id) USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER tr_payroll_items_locked BEFORE INSERT OR UPDATE OR DELETE ON payroll_items
  FOR EACH ROW EXECUTE FUNCTION saf_block_locked_item();

CREATE OR REPLACE FUNCTION saf_block_locked_child() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_run uuid;
BEGIN
  SELECT run_id INTO v_run FROM payroll_items WHERE id = COALESCE(NEW.item_id, OLD.item_id);
  IF saf_run_is_locked(v_run) THEN
    RAISE EXCEPTION 'payroll run % is approved and locked', v_run USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER tr_payroll_lines_locked BEFORE INSERT OR UPDATE OR DELETE ON payroll_lines
  FOR EACH ROW EXECUTE FUNCTION saf_block_locked_child();
CREATE TRIGGER tr_payroll_flags_locked BEFORE INSERT OR UPDATE OR DELETE ON payroll_flags
  FOR EACH ROW EXECUTE FUNCTION saf_block_locked_child();

-- The run row itself: after approval only APPROVED → DISBURSING → COMPLETED may change.
CREATE OR REPLACE FUNCTION saf_guard_locked_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('APPROVED', 'DISBURSING', 'COMPLETED') THEN
      RAISE EXCEPTION 'payroll run % is approved and cannot be deleted', OLD.id USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('APPROVED', 'DISBURSING', 'COMPLETED') THEN
    IF (NEW.type, NEW.month, NEW.params, NEW.rules_snapshot, NEW.employee_count, NEW.gross_total, NEW.deduction_total,
        NEW.net_total, NEW.approved_by_id, NEW.approved_at, NEW.on_behalf_of_user_id)
       IS DISTINCT FROM
       (OLD.type, OLD.month, OLD.params, OLD.rules_snapshot, OLD.employee_count, OLD.gross_total, OLD.deduction_total,
        OLD.net_total, OLD.approved_by_id, OLD.approved_at, OLD.on_behalf_of_user_id)
       OR NOT (NEW.status = OLD.status
               OR (OLD.status = 'APPROVED' AND NEW.status = 'DISBURSING')
               OR (OLD.status = 'DISBURSING' AND NEW.status = 'COMPLETED')) THEN
      RAISE EXCEPTION 'payroll run % is approved and locked', OLD.id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tr_payroll_runs_locked BEFORE UPDATE OR DELETE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION saf_guard_locked_run();

-- ---------- 5. Off-cycle uniqueness (used by D2 P5, landed with P-01) ---------
-- One live final settlement per employee; festival bonus titles unique per year.
CREATE UNIQUE INDEX ux_payroll_runs_settlement_live
  ON payroll_runs ((params->>'employeeId')) WHERE type = 'FINAL_SETTLEMENT' AND status <> 'CANCELLED';
CREATE UNIQUE INDEX ux_payroll_runs_bonus_title
  ON payroll_runs (extract(year FROM month), title) WHERE type = 'FESTIVAL_BONUS' AND status <> 'CANCELLED';

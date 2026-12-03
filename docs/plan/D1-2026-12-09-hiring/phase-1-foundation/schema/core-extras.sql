-- =============================================================================
-- SAF · D1 extras: what Prisma cannot declare.
-- Apply: prisma migrate dev --create-only --name r0_extras, paste this file into
-- the generated migration.sql, then prisma migrate dev.
-- CI runs `prisma migrate diff --from-migrations … --to-schema-datamodel … --exit-code`
-- to prove Prisma does not plan to drop these objects.
-- =============================================================================

-- ---------- 1. Conditional uniqueness ---------------------------------------

-- A role is granted once globally, or once per department.
CREATE UNIQUE INDEX ux_user_roles_global ON user_roles (user_id, role_id) WHERE department_id IS NULL;
CREATE UNIQUE INDEX ux_user_roles_dept   ON user_roles (user_id, role_id, department_id) WHERE department_id IS NOT NULL;

-- Exactly one live version per form and per template.
CREATE UNIQUE INDEX ux_form_versions_published     ON form_versions (form_id)     WHERE status = 'PUBLISHED';
CREATE UNIQUE INDEX ux_template_versions_published ON message_template_versions (template_id) WHERE status = 'PUBLISHED';
-- At most one draft at a time per form (editing happens on the draft).
CREATE UNIQUE INDEX ux_form_versions_draft         ON form_versions (form_id)     WHERE status = 'DRAFT';

-- One template per lookup slot; most-specific match is chosen in code.
CREATE UNIQUE INDEX ux_message_templates_slot ON message_templates
  (event_key, channel, locale, COALESCE(department_id, 0), COALESCE(designation_key, ''))
  WHERE deleted_at IS NULL AND event_key IS NOT NULL;

-- One default office location.
CREATE UNIQUE INDEX ux_office_locations_default ON office_locations ((true)) WHERE is_default AND deleted_at IS NULL;

-- One ACTIVE reminder per (kind, entity, recipient): re-triggering cannot duplicate.
CREATE UNIQUE INDEX ux_reminders_active ON reminders (kind, entity_type, entity_id, recipient_user_id) WHERE status = 'ACTIVE';

-- ---------- 2. Work-queue partial indexes (stay tiny as history grows) ------

CREATE INDEX ix_reminders_active_by_user  ON reminders (recipient_user_id, due_from) WHERE status = 'ACTIVE';
CREATE INDEX ix_scheduled_actions_due     ON scheduled_actions (run_at) WHERE status IN ('PENDING', 'ENQUEUED');
CREATE INDEX ix_outbox_pending            ON outbox_events (id) WHERE dispatched_at IS NULL;
CREATE INDEX ix_notifications_due         ON notifications (scheduled_for) WHERE status = 'PENDING';
CREATE INDEX ix_notifications_inbox_unread ON notifications (recipient_user_id, created_at DESC)
  WHERE channel = 'IN_APP' AND read_at IS NULL;
CREATE INDEX ix_sessions_live             ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_action_tokens_live        ON action_tokens (expires_at) WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE INDEX ix_delegations_live          ON approval_delegations (delegate_id, starts_at, ends_at) WHERE revoked_at IS NULL;

-- ---------- 3. JSONB, search, append-only time columns ----------------------

-- Containment filters on dynamic answers: answers @> '{"can_join_immediately": true}'.
CREATE INDEX ix_form_submissions_answers ON form_submissions USING gin (answers jsonb_path_ops);
-- Per-field sort/range indexes are added only when a screen needs one, e.g.:
-- CREATE INDEX ix_fs_expected_salary ON form_submissions (((answers->>'expected_salary')::numeric))
--   WHERE subject_type = 'APPLICATION';

-- BRIN: near-zero size for append-only timestamp columns.
CREATE INDEX ix_audit_logs_brin    ON audit_logs    USING brin (occurred_at);
CREATE INDEX ix_notifications_brin ON notifications USING brin (created_at);

-- ---------- 4. CHECK constraints --------------------------------------------

ALTER TABLE approval_delegations ADD CONSTRAINT ck_delegation_period CHECK (ends_at > starts_at);
ALTER TABLE approval_delegations ADD CONSTRAINT ck_delegation_self   CHECK (delegator_id <> delegate_id);
ALTER TABLE approval_delegations ADD CONSTRAINT ck_delegation_keys   CHECK (cardinality(permission_keys) > 0);

ALTER TABLE notification_events ADD CONSTRAINT ck_event_delay CHECK (
  (delay_min_minutes IS NULL AND delay_max_minutes IS NULL)
  OR (delay_min_minutes >= 0 AND delay_max_minutes >= delay_min_minutes)
);

ALTER TABLE notifications ADD CONSTRAINT ck_notification_recipient CHECK (
  recipient_user_id IS NOT NULL OR recipient_candidate_id IS NOT NULL OR to_address IS NOT NULL
);

ALTER TABLE form_fields ADD CONSTRAINT ck_form_field_key CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$');
ALTER TABLE files       ADD CONSTRAINT ck_file_size     CHECK (size_bytes > 0 AND size_bytes <= 20 * 1024 * 1024);
ALTER TABLE action_tokens ADD CONSTRAINT ck_token_uses  CHECK (max_uses >= 0 AND use_count >= 0);
ALTER TABLE scheduled_actions ADD CONSTRAINT ck_action_hold CHECK (status <> 'ON_HOLD' OR hold_reason IS NOT NULL);

-- ---------- 5. Append-only audit log ----------------------------------------

CREATE OR REPLACE FUNCTION saf_block_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER tr_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION saf_block_change();

-- Published form versions and template versions are frozen.
CREATE OR REPLACE FUNCTION saf_freeze_published_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND (NEW.snapshot IS DISTINCT FROM OLD.snapshot) THEN
    RAISE EXCEPTION 'published form version % cannot change', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tr_form_versions_frozen BEFORE UPDATE ON form_versions
  FOR EACH ROW EXECUTE FUNCTION saf_freeze_published_version();

CREATE OR REPLACE FUNCTION saf_freeze_published_template() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND (
       NEW.subject   IS DISTINCT FROM OLD.subject
    OR NEW.body_html IS DISTINCT FROM OLD.body_html
    OR NEW.body_text IS DISTINCT FROM OLD.body_text
    OR NEW.wa_params IS DISTINCT FROM OLD.wa_params) THEN
    RAISE EXCEPTION 'published template version % cannot change', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tr_template_versions_frozen BEFORE UPDATE ON message_template_versions
  FOR EACH ROW EXECUTE FUNCTION saf_freeze_published_template();

CREATE OR REPLACE FUNCTION saf_freeze_published_fields() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM form_versions WHERE id = COALESCE(NEW.version_id, OLD.version_id);
  IF v_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'fields of a published form version cannot change';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER tr_form_fields_frozen BEFORE INSERT OR UPDATE OR DELETE ON form_fields
  FOR EACH ROW EXECUTE FUNCTION saf_freeze_published_fields();

-- ---------- 6. Database roles (production) ----------------------------------
-- saf_owner runs migrations; saf_app is what the api/worker use.
-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO saf_app;
-- REVOKE UPDATE, DELETE ON audit_logs FROM saf_app;          -- belt and braces with the trigger
-- GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO saf_app;
-- saf_report (optional, read-only) for ad-hoc reporting: no access to *_enc columns via views.

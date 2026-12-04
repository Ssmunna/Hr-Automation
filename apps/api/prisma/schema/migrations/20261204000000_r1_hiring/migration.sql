-- CreateEnum
CREATE TYPE "CircularStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'RETURNED', 'PUBLISHED', 'CLOSED');

-- CreateEnum
CREATE TYPE "WorkMode" AS ENUM ('ON_SITE', 'REMOTE', 'HYBRID');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACTUAL', 'INTERNSHIP');

-- CreateEnum
CREATE TYPE "AssignmentRole" AS ENUM ('CV_SORTER', 'INTERVIEWER', 'TECH_REVIEWER');

-- CreateEnum
CREATE TYPE "ApplicationSource" AS ENUM ('WEB_FORM', 'EMAIL');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('APPLIED', 'ON_HOLD', 'SHORTLIST_PENDING', 'INTERVIEW_INVITED', 'INTERVIEW_BOOKED', 'INTERVIEWED', 'CEO_CHOICE_PENDING', 'FINAL_INVITED', 'FINAL_BOOKED', 'CEO_DECISION_PENDING', 'SELECTED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "RejectionStage" AS ENUM ('NOT_SHORTLISTED', 'AFTER_INTERVIEW', 'CEO_DECLINED_INTERVIEW', 'AFTER_CEO');

-- CreateEnum
CREATE TYPE "SortDecision" AS ENUM ('SHORTLIST', 'NOT_SHORTLIST', 'HOLD');

-- CreateEnum
CREATE TYPE "ShortlistStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED');

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'AUTO_REPLIED', 'CONVERTED', 'IGNORED');

-- CreateTable
CREATE TABLE "circulars" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "slug" VARCHAR(140) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "department_id" INTEGER NOT NULL,
    "designation_key" VARCHAR(80),
    "is_tech_role" BOOLEAN NOT NULL DEFAULT false,
    "work_mode" "WorkMode" NOT NULL DEFAULT 'ON_SITE',
    "employment_type" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
    "vacancies" INTEGER NOT NULL DEFAULT 1,
    "salary_min" DECIMAL(14,2),
    "salary_max" DECIMAL(14,2),
    "show_salary" BOOLEAN NOT NULL DEFAULT false,
    "deadline" DATE NOT NULL,
    "office_location_id" INTEGER,
    "application_form_id" INTEGER,
    "circular_submission_id" UUID,
    "status" "CircularStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "returned_at" TIMESTAMPTZ(3),
    "return_comment" VARCHAR(1000),
    "closed_at" TIMESTAMPTZ(3),
    "closed_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "circulars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "circular_assignments" (
    "id" UUID NOT NULL,
    "circular_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "AssignmentRole" NOT NULL,
    "assigned_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(3),
    "removed_by_id" UUID,

    CONSTRAINT "circular_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidates" (
    "id" UUID NOT NULL,
    "full_name" VARCHAR(160) NOT NULL,
    "email" CITEXT NOT NULL,
    "phone" VARCHAR(20),
    "father_name" VARCHAR(160),
    "address" VARCHAR(500),
    "nid_enc" BYTEA,
    "nid_hash" CHAR(64),
    "nid_last4" VARCHAR(4),
    "whatsapp_consent" BOOLEAN NOT NULL DEFAULT false,
    "whatsapp_consent_at" TIMESTAMPTZ(3),
    "anonymized_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_consents" (
    "id" BIGSERIAL NOT NULL,
    "candidate_id" UUID NOT NULL,
    "channel" "Channel" NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "source" VARCHAR(40) NOT NULL,
    "application_id" UUID,
    "ip" INET,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL,
    "circular_id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "source" "ApplicationSource" NOT NULL DEFAULT 'WEB_FORM',
    "submission_id" UUID NOT NULL,
    "cv_file_id" UUID,
    "expected_salary" DECIMAL(14,2),
    "status" "ApplicationStatus" NOT NULL DEFAULT 'APPLIED',
    "status_changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hold_reason" VARCHAR(1000),
    "rejection_stage" "RejectionStage",
    "rejection_reason" VARCHAR(1000),
    "rejection_action_id" UUID,
    "rejected_at" TIMESTAMPTZ(3),
    "withdrawn_reason" VARCHAR(1000),
    "editable_until" TIMESTAMPTZ(3),
    "applied_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_status_history" (
    "id" BIGSERIAL NOT NULL,
    "application_id" UUID NOT NULL,
    "from_status" "ApplicationStatus",
    "to_status" "ApplicationStatus" NOT NULL,
    "actor_type" "ActorType" NOT NULL,
    "actor_user_id" UUID,
    "on_behalf_of_user_id" UUID,
    "reason" VARCHAR(1000),
    "meta" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shortlists" (
    "id" UUID NOT NULL,
    "circular_id" UUID NOT NULL,
    "batch_no" INTEGER NOT NULL,
    "status" "ShortlistStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID NOT NULL,
    "submitted_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(3),
    "decided_by_id" UUID,
    "on_behalf_of_user_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "return_comment" VARCHAR(1000),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shortlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shortlist_items" (
    "id" UUID NOT NULL,
    "shortlist_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "decision" "SortDecision" NOT NULL,
    "note" VARCHAR(1000),
    "decided_by_id" UUID NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shortlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" UUID NOT NULL,
    "gmail_message_id" VARCHAR(64) NOT NULL,
    "gmail_thread_id" VARCHAR(64),
    "from_email" CITEXT NOT NULL,
    "from_name" VARCHAR(200),
    "subject" VARCHAR(500),
    "body_snippet" VARCHAR(2000),
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "circular_id" UUID,
    "candidate_id" UUID,
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "auto_replied_at" TIMESTAMPTZ(3),
    "application_id" UUID,
    "ignored_by_id" UUID,
    "ignored_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_attachments" (
    "lead_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "is_cv" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "lead_attachments_pkey" PRIMARY KEY ("lead_id","file_id")
);

-- CreateTable
CREATE TABLE "saved_views" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "page_key" VARCHAR(60) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "filters" JSONB NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saved_views_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "circulars_code_key" ON "circulars"("code");

-- CreateIndex
CREATE UNIQUE INDEX "circulars_slug_key" ON "circulars"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "circulars_circular_submission_id_key" ON "circulars"("circular_submission_id");

-- CreateIndex
CREATE INDEX "circulars_status_deadline_idx" ON "circulars"("status", "deadline");

-- CreateIndex
CREATE INDEX "circulars_department_id_status_idx" ON "circulars"("department_id", "status");

-- CreateIndex
CREATE INDEX "ix_circulars_title_trgm" ON "circulars" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "circular_assignments_user_id_role_idx" ON "circular_assignments"("user_id", "role");

-- CreateIndex
CREATE INDEX "circular_assignments_circular_id_role_idx" ON "circular_assignments"("circular_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "candidates_email_key" ON "candidates"("email");

-- CreateIndex
CREATE INDEX "candidates_nid_hash_idx" ON "candidates"("nid_hash");

-- CreateIndex
CREATE INDEX "ix_candidates_name_trgm" ON "candidates" USING GIN ("full_name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "ix_candidates_phone_trgm" ON "candidates" USING GIN ("phone" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "candidate_consents_candidate_id_created_at_idx" ON "candidate_consents"("candidate_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "applications_submission_id_key" ON "applications"("submission_id");

-- CreateIndex
CREATE INDEX "applications_circular_id_status_idx" ON "applications"("circular_id", "status");

-- CreateIndex
CREATE INDEX "applications_status_status_changed_at_idx" ON "applications"("status", "status_changed_at");

-- CreateIndex
CREATE INDEX "applications_candidate_id_idx" ON "applications"("candidate_id");

-- CreateIndex
CREATE UNIQUE INDEX "applications_circular_id_candidate_id_key" ON "applications"("circular_id", "candidate_id");

-- CreateIndex
CREATE INDEX "application_status_history_application_id_created_at_idx" ON "application_status_history"("application_id", "created_at");

-- CreateIndex
CREATE INDEX "application_status_history_to_status_created_at_idx" ON "application_status_history"("to_status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "shortlists_circular_id_batch_no_key" ON "shortlists"("circular_id", "batch_no");

-- CreateIndex
CREATE INDEX "shortlist_items_application_id_idx" ON "shortlist_items"("application_id");

-- CreateIndex
CREATE UNIQUE INDEX "shortlist_items_shortlist_id_application_id_key" ON "shortlist_items"("shortlist_id", "application_id");

-- CreateIndex
CREATE UNIQUE INDEX "leads_gmail_message_id_key" ON "leads"("gmail_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "leads_application_id_key" ON "leads"("application_id");

-- CreateIndex
CREATE INDEX "leads_status_received_at_idx" ON "leads"("status", "received_at" DESC);

-- CreateIndex
CREATE INDEX "leads_from_email_idx" ON "leads"("from_email");

-- CreateIndex
CREATE UNIQUE INDEX "saved_views_user_id_page_key_name_key" ON "saved_views"("user_id", "page_key", "name");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_candidate_id_fkey" FOREIGN KEY ("recipient_candidate_id") REFERENCES "candidates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circulars" ADD CONSTRAINT "circulars_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circulars" ADD CONSTRAINT "circulars_office_location_id_fkey" FOREIGN KEY ("office_location_id") REFERENCES "office_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circulars" ADD CONSTRAINT "circulars_application_form_id_fkey" FOREIGN KEY ("application_form_id") REFERENCES "form_definitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circulars" ADD CONSTRAINT "circulars_circular_submission_id_fkey" FOREIGN KEY ("circular_submission_id") REFERENCES "form_submissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circulars" ADD CONSTRAINT "circulars_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circulars" ADD CONSTRAINT "circulars_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circulars" ADD CONSTRAINT "circulars_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circular_assignments" ADD CONSTRAINT "circular_assignments_circular_id_fkey" FOREIGN KEY ("circular_id") REFERENCES "circulars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circular_assignments" ADD CONSTRAINT "circular_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "circular_assignments" ADD CONSTRAINT "circular_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_consents" ADD CONSTRAINT "candidate_consents_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_circular_id_fkey" FOREIGN KEY ("circular_id") REFERENCES "circulars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "form_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_cv_file_id_fkey" FOREIGN KEY ("cv_file_id") REFERENCES "files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlists" ADD CONSTRAINT "shortlists_circular_id_fkey" FOREIGN KEY ("circular_id") REFERENCES "circulars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlists" ADD CONSTRAINT "shortlists_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlist_items" ADD CONSTRAINT "shortlist_items_shortlist_id_fkey" FOREIGN KEY ("shortlist_id") REFERENCES "shortlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlist_items" ADD CONSTRAINT "shortlist_items_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shortlist_items" ADD CONSTRAINT "shortlist_items_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_circular_id_fkey" FOREIGN KEY ("circular_id") REFERENCES "circulars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "candidates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_attachments" ADD CONSTRAINT "lead_attachments_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_attachments" ADD CONSTRAINT "lead_attachments_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


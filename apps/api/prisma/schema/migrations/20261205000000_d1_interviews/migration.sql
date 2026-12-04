-- CreateEnum
CREATE TYPE "InterviewRound" AS ENUM ('FIRST', 'FINAL');

-- CreateEnum
CREATE TYPE "InterviewMode" AS ENUM ('ON_SITE', 'ONLINE');

-- CreateEnum
CREATE TYPE "SlotStatus" AS ENUM ('OPEN', 'BOOKED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('OPEN', 'BOOKED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "InterviewStatus" AS ENUM ('BOOKED', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "PanelRole" AS ENUM ('OWNER', 'PANEL', 'TECH_REVIEWER');

-- CreateEnum
CREATE TYPE "Verdict" AS ENUM ('LIKE', 'DISLIKE');

-- CreateEnum
CREATE TYPE "RoutingOutcome" AS ENUM ('ALL_LIKE', 'SOME_LIKE', 'NONE_LIKE');

-- CreateTable
CREATE TABLE "interview_slots" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "round" "InterviewRound" NOT NULL DEFAULT 'FIRST',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "mode" "InterviewMode" NOT NULL,
    "office_location_id" INTEGER,
    "meeting_url" VARCHAR(1000),
    "circular_id" UUID,
    "series_id" UUID,
    "status" "SlotStatus" NOT NULL DEFAULT 'OPEN',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(3),

    CONSTRAINT "interview_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_invitations" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "round" "InterviewRound" NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'OPEN',
    "token_id" UUID,
    "invited_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "reminder_sent_at" TIMESTAMPTZ(3),
    "booked_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,

    CONSTRAINT "interview_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interviews" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "slot_id" UUID NOT NULL,
    "round" "InterviewRound" NOT NULL,
    "status" "InterviewStatus" NOT NULL DEFAULT 'BOOKED',
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "mode" "InterviewMode" NOT NULL,
    "office_location_id" INTEGER,
    "meeting_url" VARCHAR(1000),
    "booked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "booked_by_type" "ActorType" NOT NULL DEFAULT 'CANDIDATE',
    "booked_by_user_id" UUID,
    "replaces_interview_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" VARCHAR(1000),
    "completed_at" TIMESTAMPTZ(3),
    "no_show_at" TIMESTAMPTZ(3),
    "no_show_by_id" UUID,
    "routing_outcome" "RoutingOutcome",
    "routed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_panel_members" (
    "interview_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "PanelRole" NOT NULL,
    "added_by_id" UUID,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "excused_at" TIMESTAMPTZ(3),
    "excused_by_id" UUID,
    "excused_reason" VARCHAR(500),

    CONSTRAINT "interview_panel_members_pkey" PRIMARY KEY ("interview_id","user_id")
);

-- CreateTable
CREATE TABLE "interview_feedback" (
    "id" UUID NOT NULL,
    "interview_id" UUID NOT NULL,
    "reviewer_user_id" UUID NOT NULL,
    "role" "PanelRole" NOT NULL,
    "submission_id" UUID NOT NULL,
    "verdict" "Verdict" NOT NULL,
    "reasoning" VARCHAR(4000) NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interview_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "interview_slots_owner_user_id_starts_at_idx" ON "interview_slots"("owner_user_id", "starts_at");

-- CreateIndex
CREATE INDEX "interview_slots_round_status_starts_at_idx" ON "interview_slots"("round", "status", "starts_at");

-- CreateIndex
CREATE INDEX "interview_invitations_status_invited_at_idx" ON "interview_invitations"("status", "invited_at");

-- CreateIndex
CREATE UNIQUE INDEX "interviews_replaces_interview_id_key" ON "interviews"("replaces_interview_id");

-- CreateIndex
CREATE INDEX "interviews_application_id_round_idx" ON "interviews"("application_id", "round");

-- CreateIndex
CREATE INDEX "interviews_status_starts_at_idx" ON "interviews"("status", "starts_at");

-- CreateIndex
CREATE INDEX "interview_panel_members_user_id_idx" ON "interview_panel_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "interview_feedback_submission_id_key" ON "interview_feedback"("submission_id");

-- CreateIndex
CREATE UNIQUE INDEX "interview_feedback_interview_id_reviewer_user_id_key" ON "interview_feedback"("interview_id", "reviewer_user_id");

-- AddForeignKey
ALTER TABLE "interview_slots" ADD CONSTRAINT "interview_slots_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_slots" ADD CONSTRAINT "interview_slots_office_location_id_fkey" FOREIGN KEY ("office_location_id") REFERENCES "office_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_slots" ADD CONSTRAINT "interview_slots_circular_id_fkey" FOREIGN KEY ("circular_id") REFERENCES "circulars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_invitations" ADD CONSTRAINT "interview_invitations_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "interview_invitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "interview_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_office_location_id_fkey" FOREIGN KEY ("office_location_id") REFERENCES "office_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_replaces_interview_id_fkey" FOREIGN KEY ("replaces_interview_id") REFERENCES "interviews"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_panel_members" ADD CONSTRAINT "interview_panel_members_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_panel_members" ADD CONSTRAINT "interview_panel_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "interviews"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_reviewer_user_id_fkey" FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "form_submissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


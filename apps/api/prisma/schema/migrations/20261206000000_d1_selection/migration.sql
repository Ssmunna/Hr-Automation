-- CreateEnum
CREATE TYPE "CeoDecisionKind" AS ENUM ('INTERVIEW_CHOICE', 'FINAL');

-- CreateEnum
CREATE TYPE "CeoOutcome" AS ENUM ('TAKE_INTERVIEW', 'SELECT', 'REJECT');

-- CreateTable
CREATE TABLE "ceo_decisions" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "kind" "CeoDecisionKind" NOT NULL,
    "outcome" "CeoOutcome" NOT NULL,
    "note" VARCHAR(2000),
    "decided_by_id" UUID NOT NULL,
    "on_behalf_of_user_id" UUID,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "superseded_at" TIMESTAMPTZ(3),

    CONSTRAINT "ceo_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ceo_decisions_application_id_kind_idx" ON "ceo_decisions"("application_id", "kind");

-- AddForeignKey
ALTER TABLE "ceo_decisions" ADD CONSTRAINT "ceo_decisions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ceo_decisions" ADD CONSTRAINT "ceo_decisions_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


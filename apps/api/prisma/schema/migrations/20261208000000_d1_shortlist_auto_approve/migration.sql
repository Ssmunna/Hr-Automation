-- AlterTable
ALTER TABLE "circulars" ADD COLUMN     "shortlist_auto_approve_hours" INTEGER;

-- AlterTable
ALTER TABLE "shortlists" ADD COLUMN     "auto_approve_action_id" UUID,
ADD COLUMN     "auto_approve_at" TIMESTAMPTZ(3);

-- A week at most: longer than that is a forgotten shortlist, not a delegated one.
ALTER TABLE "circulars" ADD CONSTRAINT "ck_circular_shortlist_auto_approve_hours"
  CHECK ("shortlist_auto_approve_hours" IS NULL OR "shortlist_auto_approve_hours" BETWEEN 1 AND 168);

-- An approval may now come from the automatic timer: then no person decided, but the action that did it is recorded.
ALTER TABLE "shortlists" DROP CONSTRAINT ck_shortlist_decided;
ALTER TABLE "shortlists" ADD CONSTRAINT ck_shortlist_decided CHECK (
  status <> 'APPROVED'
  OR (decided_at IS NOT NULL AND (decided_by_id IS NOT NULL OR auto_approve_action_id IS NOT NULL))
);

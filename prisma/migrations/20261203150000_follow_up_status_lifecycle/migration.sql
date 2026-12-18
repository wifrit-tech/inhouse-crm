CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED', 'MISSED');

ALTER TABLE "LeadFollowUp"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "FollowUpStatus" USING "status"::"FollowUpStatus",
  ALTER COLUMN "status" SET DEFAULT 'PENDING';

ALTER TYPE "LeadLifecycleStatus" ADD VALUE 'INVALID';

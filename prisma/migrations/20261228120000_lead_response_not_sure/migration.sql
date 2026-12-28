-- What the lead said when a call was picked up, and a status for leads who are undecided.
ALTER TYPE "LeadLifecycleStatus" ADD VALUE 'NOT_SURE';

CREATE TYPE "LeadResponse" AS ENUM ('INTERESTED', 'NOT_SURE', 'NOT_INTERESTED', 'CALL_LATER');

ALTER TABLE "LeadFollowUp" ADD COLUMN "leadResponse" "LeadResponse";

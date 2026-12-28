ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordSetAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS "registrationId" VARCHAR(191);
CREATE UNIQUE INDEX IF NOT EXISTS "Student_organizationId_registrationId_key"
ON "Student"("organizationId", "registrationId");

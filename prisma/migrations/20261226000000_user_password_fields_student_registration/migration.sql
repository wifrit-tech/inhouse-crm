-- AlterTable
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "passwordSetAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Student" ADD COLUMN IF NOT EXISTS "registrationId" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Student_organizationId_registrationId_key" ON "Student"("organizationId", "registrationId");

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "passwordSetAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "registrationId" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Student_organizationId_registrationId_key" ON "Student"("organizationId", "registrationId");

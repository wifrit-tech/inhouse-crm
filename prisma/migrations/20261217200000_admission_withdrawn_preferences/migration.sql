ALTER TABLE "CollegeApplication"
  ADD COLUMN "withdrawnAt" TIMESTAMP(3);

DROP INDEX "CollegeApplication_organizationId_studentId_collegeId_key";

CREATE UNIQUE INDEX "CollegeApplication_organizationId_studentId_collegeId_key"
  ON "CollegeApplication"("organizationId", "studentId", "collegeId")
  WHERE "withdrawnAt" IS NULL;

DROP INDEX "CollegeApplication_organizationId_studentId_preference_key";

CREATE UNIQUE INDEX "CollegeApplication_organizationId_studentId_preference_key"
  ON "CollegeApplication"("organizationId", "studentId", "preference")
  WHERE "withdrawnAt" IS NULL;

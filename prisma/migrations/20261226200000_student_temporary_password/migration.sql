CREATE TABLE "StudentTemporaryPassword" (
  "userId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "passwordCipher" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudentTemporaryPassword_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "StudentTemporaryPassword_userId_organizationId_fkey" FOREIGN KEY ("userId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StudentTemporaryPassword_userId_organizationId_key" ON "StudentTemporaryPassword"("userId", "organizationId");

ALTER TABLE "StudentTemporaryPassword" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudentTemporaryPassword" FORCE ROW LEVEL SECURITY;
CREATE POLICY student_temporary_password_isolation ON "StudentTemporaryPassword" FOR ALL USING ("organizationId" = public.crm_current_organization_id()) WITH CHECK ("organizationId" = public.crm_current_organization_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "StudentTemporaryPassword" TO crm_app;

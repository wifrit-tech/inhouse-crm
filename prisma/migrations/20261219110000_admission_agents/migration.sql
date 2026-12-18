CREATE TABLE "Agent" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "handledBy" TEXT NOT NULL,
  "countryId" TEXT,
  "collegeId" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Agent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Agent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Agent_countryId_fkey"
    FOREIGN KEY ("countryId") REFERENCES "Country"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Agent_collegeId_organizationId_fkey"
    FOREIGN KEY ("collegeId", "organizationId")
    REFERENCES "College"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Agent_id_organizationId_key"
  ON "Agent"("id", "organizationId");
CREATE INDEX "Agent_organizationId_isActive_name_idx"
  ON "Agent"("organizationId", "isActive", "name");

ALTER TABLE "Agent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Agent" FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_organization_isolation ON "Agent"
  FOR ALL
  USING ("organizationId" = public.crm_current_organization_id())
  WITH CHECK ("organizationId" = public.crm_current_organization_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Agent" TO crm_app;

-- New permission grants start disabled. Existing customized rows are preserved.
INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
SELECT gen_random_uuid()::text, "Organization"."id", role_row."role"::"Role", 'agents:manage', 'NONE'
FROM "Organization"
CROSS JOIN (VALUES ('CRM_ORGANIZATION_ADMIN'), ('ADMISSION')) AS role_row("role")
WHERE "Organization"."workspaceType" = 'INTERNAL'
ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;

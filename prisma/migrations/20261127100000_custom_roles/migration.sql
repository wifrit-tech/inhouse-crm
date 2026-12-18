CREATE TABLE "CustomRole" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomRole_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomRoleGrant" (
    "id" TEXT NOT NULL,
    "customRoleId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "scope" "GrantScope" NOT NULL,
    CONSTRAINT "CustomRoleGrant_pkey" PRIMARY KEY ("id")
);

ALTER TABLE
    "User"
ADD
    COLUMN "customRoleId" TEXT;

CREATE UNIQUE INDEX "CustomRole_organizationId_code_key" ON "CustomRole"("organizationId", "code");

CREATE UNIQUE INDEX "CustomRole_organizationId_name_key" ON "CustomRole"("organizationId", "name");

CREATE INDEX "CustomRole_organizationId_active_idx" ON "CustomRole"("organizationId", "active");

CREATE UNIQUE INDEX "CustomRoleGrant_customRoleId_permission_key" ON "CustomRoleGrant"("customRoleId", "permission");

CREATE INDEX "CustomRoleGrant_customRoleId_idx" ON "CustomRoleGrant"("customRoleId");

CREATE INDEX "User_organizationId_customRoleId_idx" ON "User"("organizationId", "customRoleId");

ALTER TABLE
    "CustomRole"
ADD
    CONSTRAINT "CustomRole_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE
    "CustomRoleGrant"
ADD
    CONSTRAINT "CustomRoleGrant_customRoleId_fkey" FOREIGN KEY ("customRoleId") REFERENCES "CustomRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE
    "User"
ADD
    CONSTRAINT "User_customRoleId_fkey" FOREIGN KEY ("customRoleId") REFERENCES "CustomRole"("id") ON DELETE
SET
    NULL ON UPDATE CASCADE;
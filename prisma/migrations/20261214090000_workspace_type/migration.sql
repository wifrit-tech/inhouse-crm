-- CreateEnum
CREATE TYPE "WorkspaceType" AS ENUM ('SAAS', 'INTERNAL');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "workspaceType" "WorkspaceType" NOT NULL DEFAULT 'SAAS';

-- CreateIndex
CREATE UNIQUE INDEX "Organization_single_internal_workspace_idx" ON "Organization"("workspaceType") WHERE ("workspaceType" = 'INTERNAL');

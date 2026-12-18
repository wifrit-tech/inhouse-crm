-- Align Student tenant-scoped indexes with schema.prisma relation order.
-- Unique key follows the (userId, organizationId) relation field order; the
-- organization-first lookup pattern stays available as a plain index.

CREATE UNIQUE INDEX "Student_userId_organizationId_key"
  ON "Student"("userId", "organizationId");

DROP INDEX "Student_organizationId_userId_key";

CREATE INDEX "Student_organizationId_userId_idx"
  ON "Student"("organizationId", "userId");

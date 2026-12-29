-- Both columns are optional, so existing code and rows keep working unchanged.
ALTER TABLE "Student" ADD COLUMN "updatesSeenAt" TIMESTAMP(3);
ALTER TABLE "CollegeApplication" ADD COLUMN "slug" TEXT;
CREATE UNIQUE INDEX "CollegeApplication_organizationId_slug_key" ON "CollegeApplication"("organizationId", "slug");

-- Readable addresses for existing applications, oldest first. Same rules as application-slug.ts.
DO $$
DECLARE
  org_id text;
  application record;
  base text;
  candidate text;
  suffix integer;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    FOR application IN
      SELECT a."id", s."fullName" || ' ' || c."name" AS title
      FROM "CollegeApplication" a
      JOIN "Student" s ON s."id" = a."studentId" AND s."organizationId" = a."organizationId"
      JOIN "College" c ON c."id" = a."collegeId" AND c."organizationId" = a."organizationId"
      WHERE a."organizationId" = org_id AND a."slug" IS NULL
      ORDER BY a."createdAt", a."id"
    LOOP
      base := regexp_replace(normalize(application.title, NFKD), '[\u0300-\u036f]', '', 'g');
      base := trim(BOTH '-' FROM regexp_replace(lower(base), '[^a-z0-9]+', '-', 'g'));
      base := trim(BOTH '-' FROM left(base, 80));
      IF base = '' THEN base := 'application'; END IF;
      candidate := base;
      suffix := 1;
      WHILE EXISTS (SELECT 1 FROM "CollegeApplication" WHERE "organizationId" = org_id AND "slug" = candidate) LOOP
        suffix := suffix + 1;
        candidate := base || '-' || suffix;
      END LOOP;
      UPDATE "CollegeApplication" SET "slug" = candidate WHERE "id" = application."id" AND "organizationId" = org_id;
    END LOOP;
  END LOOP;
END $$;

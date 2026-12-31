-- Options for the Exam / Interview form, for INTERNAL workspaces only. No table and no application changes.
-- Safe to run again: an option that already exists, by code or by label, is not added a second time.
-- Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM "Organization" WHERE "id" = org_id AND "workspaceType" = 'INTERNAL');

    INSERT INTO "LookupValue" ("id", "organizationId", "category", "code", "label", "sortOrder", "isActive", "isSystem", "isRequired", "createdAt", "updatedAt")
    SELECT 'exo_' || substr(md5(org_id || ':' || d.category || ':' || d.code), 1, 24), org_id, d.category, d.code, d.label, d.sort_order, true, true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM (VALUES
      ('college_application.exam_type', 'EXAM', 'Exam', 1),
      ('college_application.exam_type', 'INTERVIEW', 'Interview', 2),
      ('college_application.exam_mode', 'ONLINE', 'Online', 1),
      ('college_application.exam_mode', 'OFFLINE', 'Offline', 2)
    ) AS d(category, code, label, sort_order)
    WHERE NOT EXISTS (
      SELECT 1 FROM "LookupValue" l
      WHERE l."organizationId" = org_id AND l."category" = d.category
        AND d.code IN (upper(btrim(l."code")), upper(btrim(l."label")))
    )
    ON CONFLICT ("organizationId", "category", "code") DO NOTHING;

    -- The form starts at Pending, and an exam cannot be scheduled without Scheduled.
    UPDATE "LookupValue" SET "isActive" = true, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "organizationId" = org_id AND "category" = 'college_application.exam_status'
      AND "code" IN ('PENDING', 'SCHEDULED') AND NOT "isActive";
  END LOOP;
  PERFORM set_config('app.organization_id', '', true);
END $$;

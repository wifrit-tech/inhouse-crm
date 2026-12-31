-- Visa countdown, visa alerts and luggage for INTERNAL workspaces. Only new columns; no row is deleted.
ALTER TABLE "CollegeApplication"
  ADD COLUMN "visaReceivedOn" DATE,
  ADD COLUMN "visaAlertDay" INTEGER;
CREATE INDEX "CollegeApplication_organizationId_visaReceivedOn_idx" ON "CollegeApplication"("organizationId", "visaReceivedOn");

ALTER TABLE "BatchStudent"
  ADD COLUMN "luggageAddedAt" TIMESTAMP(3),
  ADD COLUMN "luggageAddedById" TEXT,
  ADD CONSTRAINT "BatchStudent_luggageAddedById_organizationId_fkey" FOREIGN KEY ("luggageAddedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Visas that are already received get their entry date from the status history, as a day in India.
-- Alerts that are already due count as sent, so nobody is messaged about an old visa.
-- Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);

    UPDATE "CollegeApplication" a
    SET "visaReceivedOn" = received."day",
      "visaAlertDay" = CASE
        WHEN received."passed" >= 45 THEN 45
        WHEN received."passed" >= 40 THEN 40
        WHEN received."passed" >= 30 THEN 30
      END
    FROM (
      SELECT DISTINCT ON (h."applicationId") h."applicationId",
        (h."createdAt" + interval '330 minutes')::date AS "day",
        (now() AT TIME ZONE 'Asia/Kolkata')::date - (h."createdAt" + interval '330 minutes')::date AS "passed"
      FROM (
        SELECT "id", "applicationId", "createdAt", "newValue",
          lag("newValue") OVER (PARTITION BY "applicationId" ORDER BY "createdAt", "id") AS "previous"
        FROM "CollegeApplicationHistory"
        WHERE "organizationId" = org_id AND "eventType" = 'VISA_UPDATED'
      ) h
      -- Saving Received again is not a new visa.
      WHERE h."newValue" = 'RECEIVED' AND h."previous" IS DISTINCT FROM 'RECEIVED'
      ORDER BY h."applicationId", h."createdAt" DESC, h."id" DESC
    ) received, "LookupValue" v
    WHERE a."organizationId" = org_id AND a."id" = received."applicationId"
      AND v."id" = a."visaStatusId" AND v."organizationId" = org_id AND v."code" = 'RECEIVED';
  END LOOP;
END $$;

-- Dropdown options an administrator can change, for INTERNAL workspaces. Only new columns and new rows: no lead, payment
-- or application changes, and every existing option keeps its ID, code and name. rollback.sql in this folder undoes it.

-- The code of the built-in option an added option works like. Empty on built-in options.
ALTER TABLE "LookupValue" ADD COLUMN "worksLike" TEXT;
ALTER TABLE "LeadSource"
  ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "worksLike" "LeadSourceKind";

-- The chosen option when it is an added one. Empty means the built-in option in the existing enum column, which stays the
-- value all rules, filters and reports read.
ALTER TABLE "Lead"
  ADD COLUMN "statusOptionId" TEXT,
  ADD COLUMN "purposeOptionId" TEXT,
  ADD CONSTRAINT "Lead_statusOptionId_organizationId_fkey" FOREIGN KEY ("statusOptionId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Lead_purposeOptionId_organizationId_fkey" FOREIGN KEY ("purposeOptionId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Lead_organizationId_statusOptionId_idx" ON "Lead"("organizationId", "statusOptionId");
CREATE INDEX "Lead_organizationId_purposeOptionId_idx" ON "Lead"("organizationId", "purposeOptionId");

ALTER TABLE "ConsultancyEntry"
  ADD COLUMN "modeOptionId" TEXT,
  ADD CONSTRAINT "ConsultancyEntry_modeOptionId_organizationId_fkey" FOREIGN KEY ("modeOptionId", "organizationId") REFERENCES "LookupValue"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ConsultancyEntry_organizationId_modeOptionId_idx" ON "ConsultancyEntry"("organizationId", "modeOptionId");

-- Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM "Organization" WHERE "id" = org_id AND "workspaceType" = 'INTERNAL');

    -- The options these dropdowns show today, with the same names and order.
    INSERT INTO "LookupValue" ("id", "organizationId", "category", "code", "label", "sortOrder", "isActive", "isSystem", "isRequired", "createdAt", "updatedAt")
    SELECT 'ddo_' || substr(md5(org_id || ':' || d.category || ':' || d.code), 1, 24), org_id, d.category, d.code, d.label, d.sort_order, true, true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM (VALUES
      ('lead.status', 'NEW', 'New', 1),
      ('lead.status', 'CONTACTED', 'Contacted', 2),
      ('lead.status', 'QUALIFIED', 'Qualified', 3),
      ('lead.status', 'NOT_SURE', 'Not Sure', 4),
      ('lead.status', 'FOLLOW_UP', 'Follow-up Scheduled', 5),
      ('lead.status', 'CONVERTED', 'Converted', 6),
      ('lead.status', 'LOST', 'Lost', 7),
      ('lead.status', 'INVALID', 'Invalid', 8),
      ('lead.purpose', 'COURSE_ENQUIRY', 'Course Enquiry', 1),
      ('lead.purpose', 'ADMISSION', 'Admission', 2),
      ('lead.purpose', 'FEES_PRICING', 'Fees / Pricing', 3),
      ('lead.purpose', 'DEMO_REQUEST', 'Demo Request', 4),
      ('lead.purpose', 'CALLBACK_REQUEST', 'Callback Request', 5),
      ('lead.purpose', 'OTHER', 'Other', 6),
      ('payment.mode', 'CASH', 'Cash', 1),
      ('payment.mode', 'UPI', 'UPI', 2),
      ('payment.mode', 'BANK_TRANSFER', 'Bank Transfer', 3),
      ('payment.mode', 'CHEQUE', 'Cheque', 4),
      ('payment.mode', 'CARD', 'Card', 5),
      ('lead.follow_up_type', 'CALL', 'Phone Call', 1),
      ('lead.follow_up_type', 'WHATSAPP', 'WhatsApp', 2),
      ('lead.follow_up_type', 'EMAIL', 'Email', 3),
      ('lead.follow_up_type', 'MEETING', 'Meeting', 4),
      ('lead.follow_up_type', 'SECOND_CALL', 'Second Call', 5),
      ('lead.call_outcome', 'CALL_PICKUP', 'Call Pickup', 1),
      ('lead.call_outcome', 'SWITCH_OFF', 'Switch Off', 2),
      ('lead.call_outcome', 'NOT_REACHABLE', 'Not Reachable', 3),
      ('lead.call_outcome', 'NOT_ANSWERING', 'Not Answering', 4),
      ('lead.call_outcome', 'NUMBER_DOES_NOT_EXIST', 'Number Does Not Exist', 5),
      ('lead.call_outcome', 'INCOMING_NOT_AVAILABLE', 'Incoming Not Available', 6),
      ('lead.call_outcome', 'LEAD_DECLINE', 'Lead Declined', 7),
      ('lead.call_outcome', 'OTHER', 'Other', 8),
      ('lead.response', 'INTERESTED', 'Interested', 1),
      ('lead.response', 'NOT_SURE', 'Not sure', 2),
      ('lead.response', 'NOT_INTERESTED', 'Not interested', 3),
      ('lead.response', 'CALL_LATER', 'Call later', 4)
    ) AS d(category, code, label, sort_order)
    ON CONFLICT ("organizationId", "category", "code") DO NOTHING;

    -- Only the new order column. IDs, codes and names of the sources stay as they are.
    UPDATE "LeadSource" s SET "sortOrder" = d.sort_order
    FROM (VALUES ('MANUAL', 1), ('WEBSITE', 2), ('ADS', 3), ('WHATSAPP', 4), ('META_ADS', 5), ('REFERRAL', 6), ('OTHER', 7)) AS d(code, sort_order)
    WHERE s."organizationId" = org_id AND s."code" = d.code;
    -- A source added by hand earlier comes after them.
    UPDATE "LeadSource" SET "sortOrder" = 100 WHERE "organizationId" = org_id AND "sortOrder" = 0;

    INSERT INTO "RoleGrant" ("id", "organizationId", "role", "permission", "scope")
    SELECT gen_random_uuid()::text, org_id, 'CRM_ORGANIZATION_ADMIN', p, 'ALL'
    FROM unnest(ARRAY[
      'dropdowns:view', 'dropdowns:add', 'dropdowns:edit', 'dropdowns:delete',
      'custom-fields:view', 'custom-fields:add', 'custom-fields:edit', 'custom-fields:delete',
      'layouts:edit', 'layouts:publish', 'permissions:create', 'permissions:assign'
    ]) AS p
    ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
  END LOOP;
  PERFORM set_config('app.organization_id', '', true);
END $$;

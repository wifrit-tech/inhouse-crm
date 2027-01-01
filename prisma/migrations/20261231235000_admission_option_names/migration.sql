-- Normal names for the exam, invitation, visa and ticket statuses, for INTERNAL workspaces: "UNDER PROCESSING" becomes
-- "Under Processing". Only names that are still the original one change. A name somebody edited stays, and so do IDs,
-- codes, order and every record. Each change is written to the history, which rollback.sql uses to undo exactly these.

-- Row level security is forced, so each workspace is updated in its own context.
DO $$
DECLARE org_id text;
BEGIN
  FOR org_id IN SELECT id FROM public.crm_active_organization_ids() LOOP
    PERFORM set_config('app.organization_id', org_id, true);
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM "Organization" WHERE "id" = org_id AND "workspaceType" = 'INTERNAL');

    WITH names(category, code, label) AS (VALUES
      ('college_application.exam_status', 'PENDING', 'Pending'),
      ('college_application.exam_status', 'SCHEDULED', 'Scheduled'),
      ('college_application.exam_status', 'COMPLETED', 'Completed'),
      ('college_application.exam_status', 'PASSED', 'Passed'),
      ('college_application.exam_status', 'FAILED', 'Failed'),
      ('college_application.exam_status', 'RESCHEDULED', 'Rescheduled'),
      ('college_application.exam_status', 'NOT_REQUIRED', 'Not Required'),
      ('college_application.invitation_status', 'PENDING', 'Pending'),
      ('college_application.invitation_status', 'APPLIED', 'Applied'),
      ('college_application.invitation_status', 'UNDER_PROCESSING', 'Under Processing'),
      ('college_application.invitation_status', 'RECEIVED', 'Received'),
      ('college_application.invitation_status', 'REJECTED', 'Rejected'),
      ('college_application.invitation_status', 'ON_HOLD', 'On Hold'),
      ('college_application.visa_status', 'PENDING', 'Pending'),
      ('college_application.visa_status', 'APPLIED', 'Applied'),
      ('college_application.visa_status', 'UNDER_PROCESSING', 'Under Processing'),
      ('college_application.visa_status', 'RECEIVED', 'Received'),
      ('college_application.visa_status', 'REJECTED', 'Rejected'),
      ('college_application.visa_status', 'ON_HOLD', 'On Hold'),
      ('TICKET_STATUS', 'PENDING', 'Pending'),
      ('TICKET_STATUS', 'BOOKING_IN_PROGRESS', 'Booking in Progress'),
      ('TICKET_STATUS', 'BOOKED', 'Booked'),
      ('TICKET_STATUS', 'CANCELLED', 'Cancelled'),
      ('TICKET_STATUS', 'RESCHEDULED', 'Rescheduled')
    ), renamed AS (
      UPDATE "LookupValue" v SET "label" = n.label
      FROM names n
      WHERE v."organizationId" = org_id AND v."category" = n.category AND v."code" = n.code
        AND v."label" = replace(n.code, '_', ' ')
      RETURNING v."id", v."category", v."code", n.label
    )
    INSERT INTO "AuditLog" ("id", "organizationId", "action", "recordType", "recordId", "metadata", "createdAt")
    SELECT gen_random_uuid()::text, org_id, 'dropdown.option_renamed', 'LookupValue', r."id",
      jsonb_build_object(
        'dropdown', CASE r."category"
          WHEN 'college_application.exam_status' THEN 'exam-status'
          WHEN 'college_application.invitation_status' THEN 'invitation-status'
          WHEN 'college_application.visa_status' THEN 'visa-status'
          ELSE 'flight-ticket-status' END,
        'code', r."code",
        'oldValue', jsonb_build_object('label', replace(r."code", '_', ' ')),
        'newValue', jsonb_build_object('label', r.label),
        'migration', '20261231235000_admission_option_names'),
      CURRENT_TIMESTAMP
    FROM renamed r;
  END LOOP;
  PERFORM set_config('app.organization_id', '', true);
END $$;

-- This migration intentionally sorts before 20261212060438_2005.
-- It is a no-op on databases where that migration already dropped Lead.status.
DO $lead_status_backfill$
DECLARE
  issue_rows TEXT;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'Lead'
      AND column_name = 'status'
  ) THEN
    EXECUTE $unknown_statuses$
      SELECT string_agg(
        format('lead_id=%s old_status=%L', id, status), E'\n' ORDER BY id
      )
      FROM "Lead"
      WHERE status IS NULL
         OR upper(btrim(status)) NOT IN (
           'NEW', 'CONTACTED', 'QUALIFIED', 'FOLLOW_UP', 'INVALID', 'CONVERTED', 'LOST'
         )
    $unknown_statuses$ INTO issue_rows;

    IF issue_rows IS NOT NULL THEN
      RAISE EXCEPTION 'Lead.status contains values with no lifecycleStatus mapping; review rows:%', E'\n' || issue_rows;
    END IF;

    EXECUTE $conflicting_statuses$
      SELECT string_agg(
        format('lead_id=%s old_status=%L lifecycleStatus=%s', id, status, "lifecycleStatus"), E'\n' ORDER BY id
      )
      FROM "Lead"
      WHERE upper(btrim(status)) <> 'NEW'
        AND "lifecycleStatus"::text <> 'NEW'
        AND "lifecycleStatus"::text <> upper(btrim(status))
    $conflicting_statuses$ INTO issue_rows;

    IF issue_rows IS NOT NULL THEN
      RAISE EXCEPTION 'Conflicting non-NEW Lead statuses; review rows:%', E'\n' || issue_rows;
    END IF;

    EXECUTE $copy_status$
      UPDATE "Lead"
      SET "lifecycleStatus" = upper(btrim(status))::"LeadLifecycleStatus"
      WHERE "lifecycleStatus" = 'NEW'::"LeadLifecycleStatus"
        AND upper(btrim(status)) <> 'NEW'
    $copy_status$;
  END IF;
END
$lead_status_backfill$;

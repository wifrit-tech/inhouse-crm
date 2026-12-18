-- LOCAL DEV ONLY - production mein mat chalana
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_migrator') THEN
    CREATE ROLE crm_migrator NOLOGIN;
  END IF;
END
$$;

GRANT crm_migrator TO crm_app WITH INHERIT TRUE, SET TRUE;
GRANT CONNECT ON DATABASE crm_dev TO crm_app, crm_migrator;
GRANT USAGE, CREATE ON SCHEMA public TO crm_app, crm_migrator;

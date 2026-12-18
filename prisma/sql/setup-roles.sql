\set ON_ERROR_STOP on
\getenv crm_app_password CRM_APP_PASSWORD
\getenv crm_migrator_password MIGRATION_DB_PASSWORD
SELECT current_database() AS database_name \gset

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app') THEN
    CREATE ROLE crm_app;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_migrator') THEN
    CREATE ROLE crm_migrator;
  END IF;
END
$$;

ALTER ROLE crm_app WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD :'crm_app_password';
ALTER ROLE crm_migrator WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD :'crm_migrator_password';
GRANT CONNECT ON DATABASE :"database_name" TO crm_app, crm_migrator;
GRANT USAGE ON SCHEMA public TO crm_app, crm_migrator;
GRANT CREATE ON SCHEMA public TO crm_migrator;

DO $$
DECLARE obj record;
BEGIN
  FOR obj IN
    SELECT c.relkind, c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S')
  LOOP
    IF obj.relkind = 'S' THEN
      EXECUTE format('ALTER SEQUENCE public.%I OWNER TO crm_migrator', obj.relname);
    ELSE
      EXECUTE format('ALTER TABLE public.%I OWNER TO crm_migrator', obj.relname);
    END IF;
  END LOOP;
  FOR obj IN
    SELECT t.typname
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typtype IN ('e', 'd')
  LOOP
    EXECUTE format('ALTER TYPE public.%I OWNER TO crm_migrator', obj.typname);
  END LOOP;
END
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO crm_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO crm_app;
ALTER DEFAULT PRIVILEGES FOR ROLE crm_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO crm_app;
ALTER DEFAULT PRIVILEGES FOR ROLE crm_migrator IN SCHEMA public
  GRANT USAGE ON SEQUENCES TO crm_app;

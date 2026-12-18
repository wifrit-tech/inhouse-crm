CREATE OR REPLACE FUNCTION public.crm_active_organization_ids()
RETURNS TABLE (id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT organization.id
  FROM public."Organization" AS organization
  WHERE organization.status = 'ACTIVE'
$$;

ALTER FUNCTION public.crm_active_organization_ids() OWNER TO crm_migrator;
REVOKE ALL ON FUNCTION public.crm_active_organization_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crm_active_organization_ids() TO crm_app;

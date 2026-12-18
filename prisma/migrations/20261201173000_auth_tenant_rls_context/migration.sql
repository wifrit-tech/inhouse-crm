-- Authentication starts without a tenant context. Return only the matching
-- user's organization so the API can set transaction-local tenant scope
-- before reading or changing that user's row.
CREATE OR REPLACE FUNCTION public.crm_auth_user_organization(
  p_user_id text,
  p_email text
)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u."organizationId"
  FROM public."User" AS u
  WHERE ((p_user_id IS NOT NULL AND u.id = p_user_id)
      OR (p_email IS NOT NULL AND u.email = p_email))
    AND ((p_user_id IS NOT NULL) <> (p_email IS NOT NULL))
  LIMIT 1
$$;

ALTER FUNCTION public.crm_auth_user_organization(text, text) OWNER TO crm_migrator;
REVOKE ALL ON FUNCTION public.crm_auth_user_organization(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crm_auth_user_organization(text, text) TO crm_app;

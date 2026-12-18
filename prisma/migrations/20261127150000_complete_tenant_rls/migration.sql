ALTER TABLE
  "CustomRole" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
  "CustomRoleGrant" ENABLE ROW LEVEL SECURITY;

ALTER TABLE
  "TeamMember" ENABLE ROW LEVEL SECURITY;

CREATE POLICY custom_role_isolation ON "CustomRole" USING (
  "organizationId" = public.crm_current_organization_id()
) WITH CHECK (
  "organizationId" = public.crm_current_organization_id()
);

CREATE POLICY custom_role_grant_isolation ON "CustomRoleGrant" USING (
  EXISTS (
    SELECT
      1
    FROM
      "CustomRole" r
    WHERE
      r."id" = "CustomRoleGrant"."customRoleId"
      AND r."organizationId" = public.crm_current_organization_id()
  )
) WITH CHECK (
  EXISTS (
    SELECT
      1
    FROM
      "CustomRole" r
    WHERE
      r."id" = "CustomRoleGrant"."customRoleId"
      AND r."organizationId" = public.crm_current_organization_id()
  )
);

CREATE POLICY team_member_isolation ON "TeamMember" USING (
  EXISTS (
    SELECT
      1
    FROM
      "Team" t
    WHERE
      t."id" = "TeamMember"."teamId"
      AND t."organizationId" = public.crm_current_organization_id()
  )
  AND EXISTS (
    SELECT
      1
    FROM
      "User" u
    WHERE
      u."id" = "TeamMember"."userId"
      AND u."organizationId" = public.crm_current_organization_id()
  )
) WITH CHECK (
  EXISTS (
    SELECT
      1
    FROM
      "Team" t
    WHERE
      t."id" = "TeamMember"."teamId"
      AND t."organizationId" = public.crm_current_organization_id()
  )
  AND EXISTS (
    SELECT
      1
    FROM
      "User" u
    WHERE
      u."id" = "TeamMember"."userId"
      AND u."organizationId" = public.crm_current_organization_id()
  )
);
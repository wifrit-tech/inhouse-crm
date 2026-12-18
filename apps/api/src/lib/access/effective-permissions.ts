export type PermissionScope = "ALL" | "TEAM" | "SELF" | "NONE";
export type PermissionEffect = "GRANT" | "DENY";
export type PermissionGrant = { permission: string; scope: PermissionScope };
export type PermissionOverride = {
  permission: string;
  effect: PermissionEffect;
  scope?: PermissionScope;
};
export type PermissionMode = "DEPARTMENT_DEFAULTS" | "ONLY_SELECTED";

export type EffectivePermission = {
  permission: string;
  scope: PermissionScope;
  source: "DEPARTMENT" | "CUSTOM_ROLE" | "OVERRIDE" | "NONE";
  customized: boolean;
};

/** Pure resolver foundation; database reads and tenant scoping belong to callers. */
export const resolveEffectivePermissions = (input: {
  catalog: readonly string[];
  mode: PermissionMode;
  departmentGrants: readonly PermissionGrant[];
  customRoleGrants?: readonly PermissionGrant[] | null;
  overrides?: readonly PermissionOverride[];
}): EffectivePermission[] => {
  const baseline = input.mode === "ONLY_SELECTED"
    ? []
    : input.customRoleGrants ?? input.departmentGrants;
  const source = input.customRoleGrants ? "CUSTOM_ROLE" : "DEPARTMENT";
  const baselineByPermission = new Map(baseline.map((grant) => [grant.permission, grant.scope]));
  const overrideByPermission = new Map((input.overrides ?? []).map((override) => [override.permission, override]));

  return input.catalog.map((permission) => {
    const override = overrideByPermission.get(permission);
    if (override?.effect === "DENY")
      return { permission, scope: "NONE", source: "OVERRIDE", customized: true };
    if (override?.effect === "GRANT")
      return { permission, scope: override.scope ?? "ALL", source: "OVERRIDE", customized: true };
    const scope = baselineByPermission.get(permission) ?? "NONE";
    return {
      permission,
      scope,
      source: scope === "NONE" ? "NONE" : source,
      customized: false,
    };
  });
};

export const resolvePermissionScope = (input: {
  permission: string;
  mode?: PermissionMode;
  departmentGrant?: PermissionGrant | null;
  customRoleActive?: boolean;
  customRoleGrant?: PermissionGrant | null;
  override?: PermissionOverride | null;
}): PermissionScope => resolveEffectivePermissions({
  catalog: [input.permission],
  mode: input.mode ?? "DEPARTMENT_DEFAULTS",
  departmentGrants: input.departmentGrant ? [input.departmentGrant] : [],
  customRoleGrants: input.customRoleActive
    ? input.customRoleGrant ? [input.customRoleGrant] : []
    : null,
  overrides: input.override ? [input.override] : [],
})[0]!.scope;

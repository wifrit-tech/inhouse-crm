import { BATCH_ACTION_PERMISSIONS, CRM_PERMISSIONS } from "@crm/shared";
import { WORKSPACE_MODULES } from "../workspace-modules.js";
import {
  isWorkspaceModuleEnabled,
  type WorkspaceModule,
} from "../workspace-modules.js";

/** Removed from the catalog because nothing used them. Saved role grants may still hold them, and they allow nothing. */
const RETIRED_PERMISSIONS: ReadonlySet<string> = new Set(["student:updates:read"]);
export const withoutRetiredPermissions = (permissions: readonly string[]) =>
  permissions.filter((permission) => !RETIRED_PERMISSIONS.has(permission));

const BATCH_ACTIONS: ReadonlySet<string> = new Set(BATCH_ACTION_PERMISSIONS);

export const PERMISSION_MODULES: Readonly<Record<string, WorkspaceModule>> =
  Object.fromEntries(
    CRM_PERMISSIONS.map((permission) => [
      permission,
      permission.startsWith("colleges:") || permission === "agents:manage" || permission === "leads:clash-view" || permission === "documents:export" || permission === "admission-cell:read" || BATCH_ACTIONS.has(permission)
        ? "study_abroad"
        : permission.startsWith("payments:") || permission.startsWith("consultancy:")
          ? "study_abroad"
          : permission.startsWith("lookups:")
            ? "lms"
            : "crm",
    ]),
  ) as Readonly<Record<string, WorkspaceModule>>;

export class PermissionModuleError extends Error {
  constructor(public readonly permissions: string[]) {
    super("PERMISSION_MODULE_NOT_ENABLED");
    this.name = "PermissionModuleError";
  }
}

export const isWorkspaceTypeSupported = (
  workspaceType: string | null | undefined,
) => !!workspaceType && Object.hasOwn(WORKSPACE_MODULES, workspaceType);

export const assertWorkspaceTypeSupported = (
  workspaceType: string | null | undefined,
) => {
  if (!isWorkspaceTypeSupported(workspaceType))
    throw new PermissionModuleError(["workspaceType"]);
};

export const isPermissionEnabledForWorkspace = (
  workspaceType: string | null | undefined,
  permission: string,
  permissionModules: Readonly<Record<string, string>> = PERMISSION_MODULES,
) => {
  const moduleName = permissionModules[permission];
  return (
    typeof moduleName === "string" &&
    isWorkspaceModuleEnabled(
      workspaceType,
      moduleName as WorkspaceModule,
    )
  );
};

export const filterPermissionsForWorkspace = <T extends { permission: string }>(
  workspaceType: string | null | undefined,
  permissions: readonly T[],
  permissionModules: Readonly<Record<string, string>> = PERMISSION_MODULES,
) =>
  permissions.filter(({ permission }) =>
    isPermissionEnabledForWorkspace(workspaceType, permission, permissionModules),
  );

export const assertPermissionsEnabledForWorkspace = (
  workspaceType: string | null | undefined,
  permissions: readonly string[],
  permissionModules: Readonly<Record<string, string>> = PERMISSION_MODULES,
) => {
  assertWorkspaceTypeSupported(workspaceType);
  const disabled = permissions.filter(
    (permission) =>
      !isPermissionEnabledForWorkspace(
        workspaceType,
        permission,
        permissionModules,
      ),
  );
  if (disabled.length) throw new PermissionModuleError(disabled);
};

export const runWithEnabledPermissions = <T>(
  workspaceType: string | null | undefined,
  permissions: readonly string[],
  operation: () => T,
  permissionModules: Readonly<Record<string, string>> = PERMISSION_MODULES,
) => {
  assertPermissionsEnabledForWorkspace(
    workspaceType,
    permissions,
    permissionModules,
  );
  return operation();
};

import { BATCH_ACTION_PERMISSIONS, CONFIGURATION_PERMISSIONS, CRM_PERMISSIONS } from "@crm/shared";
import { WORKSPACE_MODULES } from "../workspace-modules.js";
import {
  isWorkspaceModuleEnabled,
  type WorkspaceModule,
} from "../workspace-modules.js";

const BATCH_ACTIONS: ReadonlySet<string> = new Set(BATCH_ACTION_PERMISSIONS);
const CONFIGURATION: ReadonlySet<string> = new Set(CONFIGURATION_PERMISSIONS);
const DOCUMENT_ACTIONS: ReadonlySet<string> = new Set(["documents:export", "documents:verify-1", "documents:verify-2", "documents:view-hiv"]);

export const PERMISSION_MODULES: Readonly<Record<string, WorkspaceModule>> =
  Object.fromEntries(
    CRM_PERMISSIONS.map((permission) => [
      permission,
      permission.startsWith("colleges:") || permission === "agents:manage" || permission === "leads:clash-view" || DOCUMENT_ACTIONS.has(permission) || permission === "admission-cell:read" || permission.startsWith("hard-copies:") || permission.startsWith("document-handovers:") || BATCH_ACTIONS.has(permission) || CONFIGURATION.has(permission)
        ? "study_abroad"
        : permission.startsWith("payments:") || permission.startsWith("consultancy:") || permission.startsWith("student:updates:")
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

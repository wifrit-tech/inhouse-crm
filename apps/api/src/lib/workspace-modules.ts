import type { WorkspaceType } from "../generated/prisma/enums.js";

export type WorkspaceModule = "crm" | "lms" | "study_abroad";

export const WORKSPACE_MODULES = {
  SAAS: ["crm", "lms"],
  INTERNAL: ["crm", "lms", "study_abroad"],
} as const satisfies Record<WorkspaceType, readonly WorkspaceModule[]>;

export const isWorkspaceModuleEnabled = (
  workspaceType: string | null | undefined,
  moduleName: WorkspaceModule,
) => {
  if (!workspaceType || !Object.hasOwn(WORKSPACE_MODULES, workspaceType))
    return false;
  const modules: readonly WorkspaceModule[] =
    WORKSPACE_MODULES[workspaceType as WorkspaceType];
  return modules.includes(moduleName);
};

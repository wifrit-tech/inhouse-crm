export const addWorkspaceType = <T extends { permissions: Record<string, string> }>(
  profile: T,
  workspaceType: string | undefined,
) => ({ ...profile, workspaceType });

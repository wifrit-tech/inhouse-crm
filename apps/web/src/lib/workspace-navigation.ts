export type WorkspaceType = "SAAS" | "INTERNAL";
export const isInternalWorkspace = (workspaceType: WorkspaceType | undefined): boolean => workspaceType === "INTERNAL";
export type WorkspaceLink = readonly [label: string, href: string, icon: string, permission: string];

export const INTERNAL_LINKS: readonly WorkspaceLink[] = [
  ["Overview", "/dashboard", "⌂", "leads:read"],
  ["Leads", "/dashboard/leads", "◉", "leads:read"],
  ["Lead imports", "/dashboard/imports", "\u21e7", "leads:import"],
  ["Students", "/dashboard/students", "♙", "students:read"],
  ["Colleges", "/dashboard/colleges", "▤", "colleges:read"],
  ["Applications", "/dashboard/applications", "▣", "applications:read"],
  ["Payments", "/dashboard/payments", "₹", "payments:read"],
  ["Documents", "/dashboard/documents", "▧", "documents:read"],
  ["Batches", "/dashboard/batches", "▦", "batches:read"],
  ["Lookups", "/dashboard/lookups", "☷", "lookups:read"],
  ["Reports", "/dashboard/reports", "▴", "reports:read"],
  ["Employees", "/dashboard/employees", "♙", "users:manage"],
  ["Roles & permissions", "/dashboard/roles", "◇", "roles:manage"],
  ["Account security", "/dashboard/security", "▣", ""],
  ["Sessions", "/dashboard/sessions", "▣", "security:sessions"],
];

export const ADMISSION_LINKS: readonly WorkspaceLink[] = [
  ["Associate/Agent Students", "/admission/associate-agent-students", "♙", "applications:read"],
  ["Overview", "/admission", "⌂", "applications:read"],
  ["Colleges", "/admission/colleges", "▤", "colleges:read"],
  ["Students", "/admission/students", "♙", "applications:read"],
  ["Assignments", "/admission/assignments", "⇄", "applications:manage"],
  ["Profile", "/admission/profile", "◉", "applications:read"],
];

export const linksForWorkspace = <T extends WorkspaceLink>(
  workspaceType: WorkspaceType | undefined,
  saasLinks: readonly T[],
): readonly (T | WorkspaceLink)[] =>
  workspaceType === undefined ? [] : isInternalWorkspace(workspaceType) ? INTERNAL_LINKS : saasLinks;

export const isWorkspaceRouteAllowed = (
  workspaceType: WorkspaceType | undefined,
  pathname: string,
) => {
  if (workspaceType === undefined) return false;
  if (!isInternalWorkspace(workspaceType)) return !pathname.startsWith("/student/") && !["students", "accounts", "colleges", "applications", "payments", "documents", "batches", "lookups"].some((section) => pathname === `/dashboard/${section}` || pathname.startsWith(`/dashboard/${section}/`));
  return !["deals", "contacts", "pipelines", "companies"].some(
    (section) =>
      pathname === `/dashboard/${section}` ||
      pathname.startsWith(`/dashboard/${section}/`),
  );
};

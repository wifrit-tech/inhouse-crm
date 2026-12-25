export type WorkspaceType = "SAAS" | "INTERNAL";
export type WorkspaceLink = readonly [label: string, href: string, icon: string, permission: string];
export type WorkspaceNavGroup = { label: string; links: readonly WorkspaceLink[] };

export const isInternalWorkspace = (workspaceType: WorkspaceType | undefined): boolean => workspaceType === "INTERNAL";

export const SAAS_LINKS: readonly WorkspaceLink[] = [
  ["Overview", "/dashboard", "home", "leads:read"],
  ["Leads", "/dashboard/leads", "users", "leads:read"],
  ["Follow-ups", "/dashboard/follow-ups", "clock", "leads:read"],
  ["Reports", "/dashboard/reports", "chart", "reports:read"],
  ["Lead imports", "/dashboard/imports", "\u21e7", "leads:import"],
  ["Employees", "/dashboard/employees", "users", "users:manage"],
  ["Roles & permissions", "/dashboard/roles", "shield", "roles:manage"],
  ["Account security", "/dashboard/security", "settings", ""],
  ["Sessions", "/dashboard/sessions", "devices", "security:sessions"],
];

export const INTERNAL_LINKS: readonly WorkspaceLink[] = [
  ["Overview", "/dashboard", "home", "leads:read"],
  ["Leads", "/dashboard/leads", "users", "leads:read"],
  ["Branches", "/dashboard/branches", "building", "branches:read"],
  ["Follow-ups", "/dashboard/follow-ups", "clock", "leads:read"],
  ["Reports", "/dashboard/reports", "chart", "reports:read"],
  ["Lead imports", "/dashboard/imports", "\u21e7", "leads:import"],
  ["Students", "/dashboard/students", "graduation", "students:read"],
  ["Applications", "/dashboard/applications", "file", "applications:read"],
  ["Colleges", "/dashboard/colleges", "building", "colleges:read"],
  ["Payments", "/dashboard/payments", "credit-card", "payments:read"],
  ["Lookups", "/dashboard/lookups", "list", "lookups:read"],
  ["Employees", "/dashboard/employees", "users", "users:manage"],
  ["Roles & permissions", "/dashboard/roles", "shield", "roles:manage"],
  ["Account security", "/dashboard/security", "settings", ""],
  ["Sessions", "/dashboard/sessions", "devices", "security:sessions"],
];

export const ADMISSION_LINKS: readonly WorkspaceLink[] = [
  ["Overview", "/admission", "home", "applications:read"],
  ["Students", "/admission/students", "graduation", "applications:read"],
  ["Colleges", "/admission/colleges", "building", "colleges:read"],
  ["Assignments", "/admission/assignments", "users", "applications:manage"],
  ["Associate/Agent Students", "/admission/associate-agent-students", "users", "agents:manage"],
  ["Profile", "/admission/profile", "settings", "applications:read"],
];

export const linksForWorkspace = <T extends WorkspaceLink>(
  workspaceType: WorkspaceType | undefined,
  saasLinks: readonly T[],
): readonly (T | WorkspaceLink)[] =>
  workspaceType === undefined ? [] : isInternalWorkspace(workspaceType) ? INTERNAL_LINKS : saasLinks;

export const isWorkspaceRouteAllowed = (workspaceType: WorkspaceType | undefined, pathname: string) => {
  if (workspaceType === undefined) return false;
  if (!isInternalWorkspace(workspaceType)) return !pathname.startsWith("/student/") && !["students", "accounts", "colleges", "applications", "payments", "documents", "batches", "lookups"].some((section) => pathname === `/dashboard/${section}` || pathname.startsWith(`/dashboard/${section}/`));
  return !["deals", "contacts", "pipelines", "companies"].some((section) => pathname === `/dashboard/${section}` || pathname.startsWith(`/dashboard/${section}/`));
};

const groupForLink = (link: WorkspaceLink): string => {
  const [, href] = link;
  if (href === "/dashboard") return "Home";
  if (href.startsWith("/dashboard/leads") || href.includes("follow-ups") || href.includes("reports") || href.includes("imports")) return "CRM";
  if (href.includes("students") || href.includes("applications") || href.includes("colleges")) return "Students & admissions";
  if (href.includes("payments")) return "Finance";
  if (href.includes("branches") || href.includes("employees") || href.includes("roles") || href.includes("lookups")) return "Organization";
  return "Account";
};

export const groupWorkspaceLinks = (links: readonly WorkspaceLink[]): WorkspaceNavGroup[] => {
  const order = ["Home", "CRM", "Students & admissions", "Finance", "Organization", "Account"];
  return order.flatMap((label) => {
    const grouped = links.filter((link) => groupForLink(link) === label);
    return grouped.length ? [{ label, links: grouped }] : [];
  });
};

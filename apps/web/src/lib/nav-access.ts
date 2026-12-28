import type { SessionInfo } from "./types";

/** The parts of useAuth() these rules need. */
interface Access {
  session: SessionInfo | null;
  can: (permission: string) => boolean;
}

interface PageRule {
  /** Any one of these is enough. */
  permissions?: readonly string[];
  /** Every one of these is needed. */
  allPermissions?: readonly string[];
  /** Built-in roles the API accepts, whatever permissions others hold. Empty means no staff. */
  roles?: readonly string[];
  /** The API refuses SAAS workspaces, including their admins. */
  internalOnly?: boolean;
}

const ORG_ADMIN = "CRM_ORGANIZATION_ADMIN";

/**
 * Who can open each staff page. The rules match the checks in the API, which
 * remains the real protection. Unlisted paths, such as the dashboard, sign-in
 * pages and the Admission and Accounts portals, are open here; the portals
 * check the role themselves. Add new staff pages here.
 */
const STAFF_PAGES: Record<string, PageRule> = {
  "/leads": { permissions: ["leads:read"] },
  "/clash-leads": { allPermissions: ["leads:read", "leads:clash-view"], internalOnly: true },
  "/leads/import": { permissions: ["leads:import"] },
  "/follow-ups": { permissions: ["leads:read"] },
  "/admissions": { roles: [ORG_ADMIN], internalOnly: true },
  "/agents": { roles: [ORG_ADMIN], internalOnly: true },
  "/students": { roles: [ORG_ADMIN, "COUNSELLOR"], permissions: ["students:read"], internalOnly: true },
  "/student-portal": { roles: [] },
  "/payments": { permissions: ["payments:read", "payments:verify"], internalOnly: true },
  "/organization": { permissions: ["branches:read", "colleges:read", "users:manage", "lookups:read"] },
  "/integrations": { roles: [ORG_ADMIN] },
  "/settings/security": { permissions: ["security:mfa", "security:sessions"] },
  "/platform": { roles: [ORG_ADMIN] },
};

/** Students change their password on the security page, so they need it without a permission. */
const STUDENT_PAGES = ["/student-portal", "/settings/security"];

/** For actions the API keeps for the Organization Admin, whatever permissions others hold. */
export function isOrgAdmin(session: SessionInfo | null): boolean {
  return session?.user.role === ORG_ADMIN;
}

/** The API lets Admission accounts manage their own MFA and sessions without a permission. */
export function canUseSecurity({ session, can }: Access, permission: "security:mfa" | "security:sessions"): boolean {
  return session?.user.role.toUpperCase() === "ADMISSION" || can(permission);
}

export function hasAnyPermission({ can }: Pick<Access, "can">, permissions: readonly string[]): boolean {
  return permissions.some(can);
}

/** Clash Leads exists only in INTERNAL workspaces, whatever the user's role. */
export function canViewClashes({ session, can }: Access): boolean {
  return session?.workspaceType === "INTERNAL" && can("leads:read") && can("leads:clash-view");
}

/** The name shown on the roles screens. Other permissions are shown by their code. */
export function permissionLabel(permission: string): string {
  return permission === "leads:clash-view" ? "Clash Leads: View" : permission;
}

export function canOpenPath(access: Access, path: string): boolean {
  const { session } = access;
  // Pages send visitors without a session to sign in.
  if (!session) return true;
  const page = Object.keys(STAFF_PAGES)
    .filter((prefix) => path === prefix || path.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (!page) return true;

  const role = session.user.role.toUpperCase();
  if (role === "STUDENT") return STUDENT_PAGES.includes(page);
  if (role === "ADMISSION" && page === "/settings/security") return true;

  const { permissions, allPermissions, roles, internalOnly } = STAFF_PAGES[page]!;
  if (internalOnly && session.workspaceType !== "INTERNAL") return false;
  if (roles && !roles.includes(role)) return false;
  if (allPermissions && !allPermissions.every(access.can)) return false;
  return !permissions || hasAnyPermission(access, permissions);
}

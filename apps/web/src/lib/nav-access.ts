import type { SessionInfo } from "./types";

/** The parts of useAuth() these rules need. */
interface Access {
  session: SessionInfo | null;
  can: (permission: string) => boolean;
}

/**
 * Permissions that open each staff page for a counsellor; any one is enough.
 * They match the checks in the API, which remains the real protection.
 * An empty list means counsellors never get the page. Unlisted paths, such as
 * the dashboard and sign-in pages, are open. Add new staff pages here.
 */
const COUNSELLOR_PAGES: Record<string, readonly string[]> = {
  "/leads": ["leads:read"],
  "/leads/import": ["leads:import"],
  "/follow-ups": ["leads:read"],
  "/admissions": ["applications:read"],
  "/agents": [],
  "/students": ["students:read"],
  "/student-portal": [],
  "/payments": ["payments:read", "payments:verify"],
  "/organization": ["branches:read", "colleges:read", "users:manage", "lookups:read"],
  "/integrations": [],
  "/settings/security": ["security:mfa", "security:sessions"],
  "/platform": [],
};

/** For actions the API keeps for the Organization Admin, whatever permissions others hold. */
export function isOrgAdmin(session: SessionInfo | null): boolean {
  return session?.user.role === "CRM_ORGANIZATION_ADMIN";
}

/** Roles other than Counsellor are not restricted here. */
export function hasAnyPermission({ session, can }: Access, permissions: readonly string[]): boolean {
  return session?.user.role.toUpperCase() !== "COUNSELLOR" || permissions.some(can);
}

export function canOpenPath(access: Access, path: string): boolean {
  const page = Object.keys(COUNSELLOR_PAGES)
    .filter((prefix) => path === prefix || path.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)[0];
  return !page || hasAnyPermission(access, COUNSELLOR_PAGES[page]!);
}

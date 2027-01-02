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
  /** The permissions count only when they cover the whole organization. */
  wholeOrganization?: boolean;
}

const ORG_ADMIN = "CRM_ORGANIZATION_ADMIN";
/** Either one opens Student Receipts, as in the API. */
export const RECEIPT_PERMISSIONS = ["consultancy:verify-receipts", "payments:verify"] as const;

/** Each verification has its own permission, and either one is enough to open a student from its list. */
const documentPages = (base: string): Record<string, PageRule> => ({
  [base]: {
    permissions: ["documents:read", "documents:verify-1", "documents:verify-2"],
    internalOnly: true,
  },
  [`${base}/verification/1`]: { allPermissions: ["documents:verify-1"], internalOnly: true },
  [`${base}/verification/2`]: { allPermissions: ["documents:verify-2"], internalOnly: true },
  [`${base}/reports`]: { allPermissions: ["documents:read"], internalOnly: true },
});

/** The students are those of the leads a person sees, so the page needs both. */
const HARD_COPIES: PageRule = {
  allPermissions: ["leads:read", "hard-copies:read"],
  internalOnly: true,
};

/** Document Handover has its own permissions. Those of Hard Copy do not open it. */
const DOCUMENT_HANDOVER: PageRule = {
  allPermissions: ["leads:read", "document-handovers:read"],
  internalOnly: true,
};

/**
 * Who can open each staff page. The rules match the checks in the API, which
 * remains the real protection. Unlisted paths, such as the dashboard, sign-in
 * pages and the Admission and Accounts portals, are open here; the portals
 * check the role themselves. Add new staff pages here.
 */
const STAFF_PAGES: Record<string, PageRule> = {
  "/leads": { permissions: ["leads:read"] },
  "/clash-leads": {
    allPermissions: ["leads:read", "leads:clash-view"],
    internalOnly: true,
  },
  "/leads/import": { permissions: ["leads:import"] },
  "/leads/report": {
    allPermissions: ["leads:read", "reports:read"],
    internalOnly: true,
  },
  "/follow-ups": { permissions: ["leads:read"] },
  "/hard-copies": HARD_COPIES,
  // The Admission portal is open here otherwise, but this page needs the permissions.
  "/admission-portal/hard-copies": HARD_COPIES,
  "/document-handover": DOCUMENT_HANDOVER,
  "/admission-portal/document-handover": DOCUMENT_HANDOVER,
  "/admissions": { roles: [ORG_ADMIN], internalOnly: true },
  "/agents": { roles: [ORG_ADMIN], internalOnly: true },
  "/students": {
    roles: [ORG_ADMIN, "COUNSELLOR"],
    permissions: ["students:read"],
    internalOnly: true,
  },
  "/student-portal": { roles: [] },
  "/batches": {
    allPermissions: ["batches:read"],
    internalOnly: true,
    wholeOrganization: true,
  },
  "/batches/apply": {
    allPermissions: ["batches:read", "batches:apply"],
    internalOnly: true,
    wholeOrganization: true,
  },
  "/consultancy/students": {
    allPermissions: ["consultancy:students"],
    internalOnly: true,
  },
  "/consultancy/receivables": {
    allPermissions: ["consultancy:receivables"],
    internalOnly: true,
  },
  "/consultancy/receivables/collect": {
    allPermissions: ["consultancy:receivables", "consultancy:collect"],
    internalOnly: true,
  },
  "/consultancy/receivables/statement": {
    allPermissions: ["consultancy:receivables", "consultancy:statement"],
    internalOnly: true,
  },
  "/consultancy/receipts": {
    permissions: RECEIPT_PERMISSIONS,
    internalOnly: true,
  },
  "/consultancy/refunds": {
    allPermissions: ["payments:write"],
    internalOnly: true,
  },
  "/consultancy/cancelled": {
    allPermissions: ["consultancy:cancelled"],
    internalOnly: true,
  },
  "/consultancy/cancelled/statement": {
    allPermissions: ["consultancy:cancelled", "consultancy:statement"],
    internalOnly: true,
  },
  ...documentPages("/documents"),
  ...documentPages("/admission-portal/documents"),
  // The Admission portal is open here otherwise, but its Documents and Admission Cell pages need the permission.
  "/admission-cell": {
    allPermissions: ["admission-cell:read"],
    internalOnly: true,
  },
  "/admission-portal/admission-cell": {
    allPermissions: ["admission-cell:read"],
    internalOnly: true,
  },
  "/payments": {
    permissions: ["payments:read", "payments:verify"],
    internalOnly: true,
  },
  "/organization": {
    permissions: [
      "branches:read",
      "colleges:read",
      "users:manage",
      "lookups:read",
    ],
  },
  "/integrations": { roles: [ORG_ADMIN] },
  "/settings/dropdowns": {
    allPermissions: ["dropdowns:view"],
    internalOnly: true,
    wholeOrganization: true,
  },
  "/settings/custom-fields": {
    allPermissions: ["custom-fields:view"],
    internalOnly: true,
    wholeOrganization: true,
  },
  "/settings/layouts": {
    permissions: ["layouts:edit", "layouts:publish"],
    internalOnly: true,
    wholeOrganization: true,
  },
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
export function canUseSecurity(
  { session, can }: Access,
  permission: "security:mfa" | "security:sessions",
): boolean {
  return session?.user.role.toUpperCase() === "ADMISSION" || can(permission);
}

/** The home dashboard depends on the role; every other page depends on permissions. */
const LEAD_MANAGER = "lead_manager";

export function isLeadManager(session: SessionInfo | null): boolean {
  return session?.user.customRole?.code === LEAD_MANAGER;
}

export function hasAnyPermission(
  { can }: Pick<Access, "can">,
  permissions: readonly string[],
): boolean {
  return permissions.some(can);
}

/** Clash Leads exists only in INTERNAL workspaces, whatever the user's role. */
export function canViewClashes({ session, can }: Access): boolean {
  return (
    session?.workspaceType === "INTERNAL" &&
    can("leads:read") &&
    can("leads:clash-view")
  );
}

export const BATCH_PERMISSION_LABELS: Record<string, string> = {
  "batches:read": "View",
  "batches:create": "Create",
  "batches:edit": "Edit",
  "batches:delete": "Delete",
  "batches:add-students": "Add Students",
  "batches:remove-students": "Remove Students",
  "batches:apply": "Batch Apply",
  "batches:export": "Export",
};

/** For things without an owner, where a permission counts only for the whole organization. Admins always have access. */
export function canUseForAll(
  { session }: Pick<Access, "session">,
  ...permissions: string[]
): boolean {
  if (session?.workspaceType !== "INTERNAL") return false;
  return (
    isOrgAdmin(session) ||
    permissions.every((permission) => session.permissions[permission] === "ALL")
  );
}

/** Every action in Batches also needs its View permission. */
export function canUseBatches(
  access: Pick<Access, "session">,
  ...permissions: string[]
): boolean {
  return canUseForAll(access, "batches:read", ...permissions);
}

const CONSULTANCY_PERMISSION_LABELS: Record<string, string> = {
  "consultancy:students": "Student List",
  "consultancy:receivables": "Fees Receivable",
  "consultancy:cancelled": "Cancelled Students",
  "consultancy:edit-fee": "Edit Fee",
  "consultancy:remarks": "Remarks",
  "consultancy:collect": "Collect Fee",
  "consultancy:concession": "Give Concession",
  "consultancy:statement": "View Statement and Receipt",
  "consultancy:reverse": "Reverse Entry",
  "consultancy:export": "Export",
  "consultancy:manage-ledgers": "Manage Ledgers",
  "consultancy:verify-receipts": "Verify Student Receipts",
};

/** Admission staff never have access. The API limits counsellors to their own students. */
export function canUseConsultancy(
  { session }: Pick<Access, "session">,
  ...permissions: string[]
): boolean {
  if (
    session?.workspaceType !== "INTERNAL" ||
    session.user.role.toUpperCase() === "ADMISSION"
  )
    return false;
  return (
    isOrgAdmin(session) ||
    permissions.every(
      (permission) => (session.permissions[permission] ?? "NONE") !== "NONE",
    )
  );
}

/** Any role with all of these permissions, Admission staff too. The API decides whose students each person sees. */
export function canUseDocuments(
  { session }: Pick<Access, "session">,
  ...permissions: string[]
): boolean {
  if (session?.workspaceType !== "INTERNAL") return false;
  return (
    isOrgAdmin(session) ||
    permissions.every(
      (permission) => (session.permissions[permission] ?? "NONE") !== "NONE",
    )
  );
}

/** Any role with the permission, Admission staff too. The API decides whose applications each person sees. */
export function canUseAdmissionCell({ session }: Pick<Access, "session">): boolean {
  if (session?.workspaceType !== "INTERNAL") return false;
  return (
    isOrgAdmin(session) ||
    (session.permissions["admission-cell:read"] ?? "NONE") !== "NONE"
  );
}

/** Hard Copy, and the action on it when one is named. Any role with these permissions, as in the API. */
export function canUseHardCopies(
  access: Pick<Access, "session">,
  action?: "hard-copies:manage" | "hard-copies:export",
): boolean {
  return canUseDocuments(access, "leads:read", "hard-copies:read", ...(action ? [action] : []));
}

/** Document Handover, and giving documents back when `action` is named. Any role with these permissions, as in the API. */
export function canUseHandovers(
  access: Pick<Access, "session">,
  action?: "document-handovers:manage",
): boolean {
  return canUseDocuments(access, "leads:read", "document-handovers:read", ...(action ? [action] : []));
}

const HARD_COPY_PERMISSION_LABELS: Record<string, string> = {
  "hard-copies:read": "View",
  "hard-copies:manage": "Receive and Remove",
  "hard-copies:export": "Export",
};

const DOCUMENT_PERMISSION_LABELS: Record<string, string> = {
  "documents:export": "Export",
  "documents:verify-1": "Verification 1",
  "documents:verify-2": "Verification 2",
  "documents:view-hiv": "View HIV Report",
};

const DROPDOWN_PERMISSION_LABELS: Record<string, string> = {
  "dropdowns:view": "View",
  "dropdowns:add": "Add",
  "dropdowns:edit": "Edit",
  "dropdowns:delete": "Delete",
};

const CUSTOM_FIELD_PERMISSION_LABELS: Record<string, string> = {
  "custom-fields:view": "View",
  "custom-fields:add": "Add",
  "custom-fields:edit": "Edit",
  "custom-fields:delete": "Delete",
};

/** The name shown on the roles screens. Other permissions are shown by their code. */
export function permissionLabel(permission: string): string {
  if (permission === "leads:clash-view") return "Clash Leads: View";
  const documentLabel = DOCUMENT_PERMISSION_LABELS[permission];
  if (documentLabel) return `Documents: ${documentLabel}`;
  if (permission === "admission-cell:read") return "Admission Cell: View";
  const hardCopyLabel = HARD_COPY_PERMISSION_LABELS[permission];
  if (hardCopyLabel) return `Hard Copy: ${hardCopyLabel}`;
  if (permission === "document-handovers:read") return "Document Handover: View";
  if (permission === "document-handovers:manage") return "Document Handover: Give Documents";
  const dropdownLabel = DROPDOWN_PERMISSION_LABELS[permission];
  if (dropdownLabel) return `Dropdowns: ${dropdownLabel}`;
  const customFieldLabel = CUSTOM_FIELD_PERMISSION_LABELS[permission];
  if (customFieldLabel) return `Custom Fields: ${customFieldLabel}`;
  if (permission === "layouts:edit") return "Layouts: Edit";
  if (permission === "layouts:publish") return "Layouts: Publish";
  const consultancyLabel = CONSULTANCY_PERMISSION_LABELS[permission];
  if (consultancyLabel) return `Consultancy: ${consultancyLabel}`;
  const batchLabel = BATCH_PERMISSION_LABELS[permission];
  return batchLabel ? `Batch: ${batchLabel}` : permission;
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

  const {
    permissions,
    allPermissions,
    roles,
    internalOnly,
    wholeOrganization,
  } = STAFF_PAGES[page]!;
  if (internalOnly && session.workspaceType !== "INTERNAL") return false;
  if (roles && !roles.includes(role)) return false;
  if (
    allPermissions &&
    !(wholeOrganization
      ? canUseForAll(access, ...allPermissions)
      : allPermissions.every(access.can))
  )
    return false;
  if (!permissions) return true;
  return wholeOrganization
    ? permissions.some((permission) => canUseForAll(access, permission))
    : hasAnyPermission(access, permissions);
}

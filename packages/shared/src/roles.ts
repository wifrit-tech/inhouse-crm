import { z } from "zod";

export const TENANT_SCOPED_MODELS = [
  "RoleGrant",
  "LeadImportJob",
  "Lead",
  "Contact",
  "Company",
  "Deal",
  "Task",
  "AuditLog",
] as const;
/** Prisma models with organizationId that must execute in organization context. */
export const ORGANIZATION_SCOPED_MODELS = [
  "User",
  "EmployeePassword",
  "OrganizationEmployeeNumberCounter",
  "RoleGrant",
  "Team",
  "TeamMember",
  "CustomRole",
  "CustomRoleGrant",
  "Lead",
  "Contact",
  "Company",
  "Deal",
  "Task",
  "AuditLog",
  "Branch",
  "BranchUser",
  "College",
  "EmployeeCollegeAccess",
  "EmployeeCollegeAccessHistory",
  "Agent",
  "AgentStudentImportBatch",
  "AgentStudentImportRow",
  "AgentStudentDuplicateReview",
  "Student",
  "StudentDocument",
  "Payment",
  "PaymentLink",
  "CollegeApplication",
  "CollegeApplicationHistory",
  "CollegeApplicationAssignmentHistory",
  "LookupValue",
  "LeadSource",
  "LeadCampaign",
  "LeadStatus",
  "LeadAssignment",
  "LeadBranchHistory",
  "LeadActivity",
  "LeadNote",
  "LeadFollowUp",
  "LeadDocument",
  "LeadImportJob",
  "LeadImportRow",
  "LeadClashAttempt",
  "LeadReminder",
  "IntegrationAccount",
  "IntegrationConnection",
  "WebhookEvent",
  "IntegrationSyncLog",
  "ExternalLeadReference",
  "CallLog",
  "CallRecording",
  "SalesPipeline",
  "AutomationRule",
  "AutomationExecution",
  "Notification",
  "LeadAssignmentCursor",
  "FieldBinding",
  "ConsultancyAccount",
  "ConsultancyLedger",
  "ConsultancyEntry",
  "ConsultancyRemark",
  "ConsultancyReceiptCounter",
] as const;
export const CRM_ROLES = [
  "CRM_ORGANIZATION_ADMIN",
  "SALES_MANAGER",
  "SALES_REPRESENTATIVE",
  "CRM_ANALYST",
  "SUPPORT_AGENT",
] as const;
/** Roles used by internal (non-SaaS) CRM organizations. */
export const INTERNAL_CRM_ROLES = [
  "COUNSELLOR",
  "ACCOUNTS",
  "ADMISSION",
  "BATCH",
] as const;
export const PLATFORM_ROLES = ["PLATFORM_SUPER_ADMIN"] as const;
/** Staff roles that can be assigned through invitations, per workspace. */
export const ASSIGNABLE_SAAS_ROLES = [
  "SALES_MANAGER",
  "SALES_REPRESENTATIVE",
  "CRM_ANALYST",
  "SUPPORT_AGENT",
] as const;
export const ASSIGNABLE_INTERNAL_ROLES = INTERNAL_CRM_ROLES;
export const ASSIGNABLE_ROLES = [
  ...ASSIGNABLE_SAAS_ROLES,
  ...ASSIGNABLE_INTERNAL_ROLES,
] as const;
export const assignableRolesForWorkspace = (
  workspaceType: string | null | undefined,
): readonly string[] =>
  workspaceType === "INTERNAL"
    ? ASSIGNABLE_INTERNAL_ROLES
    : ASSIGNABLE_SAAS_ROLES;
export type CrmRole = (typeof CRM_ROLES)[number];
/** What an Organization Admin can allow in the Batch module, on top of batches:read. INTERNAL workspaces only. */
export const BATCH_ACTION_PERMISSIONS = [
  "batches:create",
  "batches:edit",
  "batches:delete",
  "batches:add-students",
  "batches:remove-students",
  "batches:apply",
  "batches:export",
] as const;
/** Consultancy fees. Three pages, then the actions on them. INTERNAL workspaces only. */
export const CONSULTANCY_PERMISSIONS = [
  "consultancy:students",
  "consultancy:receivables",
  "consultancy:cancelled",
  "consultancy:edit-fee",
  "consultancy:remarks",
  "consultancy:collect",
  "consultancy:concession",
  "consultancy:statement",
  "consultancy:reverse",
  "consultancy:export",
  "consultancy:manage-ledgers",
] as const;
export const CRM_PERMISSIONS = [
  "leads:read",
  "branches:read",
  "branches:manage",
  "leads:write",
  "leads:create",
  "leads:update",
  "leads:assign",
  "leads:mark-lost",
  "leads:import",
  "leads:export",
  "leads:clash-view",
  "contacts:read",
  "contacts:write",
  "companies:read",
  "companies:write",
  "deals:read",
  "deals:write",
  "tasks:read",
  "tasks:write",
  "reports:read",
  "users:manage",
  "roles:manage",
  "security:mfa",
  "security:sessions",
  "audit:read",
  "colleges:read",
  "colleges:manage",
  "lookups:read",
  "lookups:manage",
  "students:read",
  "students:write",
  "payments:read",
  "payments:write",
  "payments:receipts:read",
  "payments:verify",
  "student:updates:read",
  "applications:read",
  "applications:manage",
  "agents:manage",
  "documents:read",
  "documents:manage",
  "batches:read",
  "batches:manage",
  ...BATCH_ACTION_PERMISSIONS,
  ...CONSULTANCY_PERMISSIONS,
] as const;

export type CrmPermission = (typeof CRM_PERMISSIONS)[number];
export type RecordScope = "ALL" | "TEAM" | "SELF" | "NONE";
export const customRoleCodeSchema = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,49}$/);

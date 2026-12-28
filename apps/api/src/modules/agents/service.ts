import type { LookupFieldKey } from "@crm/shared";
import { z } from "zod";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import type { Prisma } from "../../generated/prisma/client.js";

const agentFields = {
  name: z.string().trim().min(1).max(160),
  company: z.string().trim().min(1).max(200),
  handledBy: z.string().trim().min(1).max(160),
  countryId: z.string().trim().min(1).nullable().optional(),
  collegeId: z.string().trim().min(1).nullable().optional(),
};

export const agentCreateSchema = z.object(agentFields).strict();
export const agentUpdateSchema = z.object(agentFields).partial().strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one Agent field to update.");
export const agentStatusSchema = z.object({ isActive: z.boolean() }).strict();
export const agentListQuerySchema = z.object({
  search: z.string().trim().min(1).max(160).optional(),
  isActive: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

export type AgentInput = z.infer<typeof agentCreateSchema>;
export type AgentFilters = z.infer<typeof agentListQuerySchema>;
export type AgentAuditContext = { actorUserId: string; actorRole: string; ipAddress?: string; userAgent?: string };

export const buildAgentWhere = (organizationId: string, filters: AgentFilters) => ({
  organizationId,
  ...(filters.isActive === undefined ? {} : { isActive: filters.isActive }),
  ...(filters.search ? { OR: [
    { name: { contains: filters.search, mode: "insensitive" as const } },
    { company: { contains: filters.search, mode: "insensitive" as const } },
    { handledBy: { contains: filters.search, mode: "insensitive" as const } },
  ] } : {}),
});

const agentSelect = {
  id: true, name: true, company: true, handledBy: true, countryId: true, collegeId: true,
  isActive: true, createdAt: true, updatedAt: true,
  country: { select: { id: true, name: true } },
  college: { select: { id: true, name: true } },
} as const;

export const listAgents = async (organizationId: string, filters: AgentFilters) => {
  const where = buildAgentWhere(organizationId, filters);
  const [rows, total] = await Promise.all([
    tenantPrisma.agent.findMany({
      where, select: { ...agentSelect, _count: { select: { students: true } } }, orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize,
    }),
    tenantPrisma.agent.count({ where }),
  ]);
  return {
    agents: rows.map(({ _count, ...agent }) => ({ ...agent, studentCount: _count.students, cancelledCount: 0 })),
    pagination: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.ceil(total / filters.pageSize) },
  };
};

const validateReferences = async (
  organizationId: string,
  input: Pick<AgentInput, "countryId" | "collegeId">,
) => {
  if (input.countryId) {
    const country = await tenantPrisma.country.findUnique({ where: { id: input.countryId }, select: { id: true } });
    if (!country) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid country.");
  }
  if (input.collegeId) {
    await assertAgentCollegeInOrganization(organizationId, input.collegeId, (where) =>
      tenantPrisma.college.findFirst({ where, select: { id: true } }),
    );
  }
};

export const agentCollegeReferenceWhere = (organizationId: string, collegeId: string) => ({
  id: collegeId,
  organizationId,
});

export const assertAgentCollegeInOrganization = async (
  organizationId: string,
  collegeId: string,
  findCollege: (where: ReturnType<typeof agentCollegeReferenceWhere>) => Promise<{ id: string } | null>,
) => {
  const college = await findCollege(agentCollegeReferenceWhere(organizationId, collegeId));
  if (!college) throw new ApiError(400, "VALIDATION_ERROR", "Choose a college from your organization.");
};

/** Active values of the category the admin bound to the student status field; empty until it is bound. */
const studentStatusOptions = async (organizationId: string) => {
  const fieldKey: LookupFieldKey = "student.status";
  const binding = await tenantPrisma.fieldBinding.findUnique({ where: { organizationId_fieldKey: { organizationId, fieldKey } }, select: { category: true } });
  if (!binding) return [];
  return tenantPrisma.lookupValue.findMany({ where: { organizationId, category: binding.category, isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }], select: { id: true, code: true, label: true } });
};

/** onlyAssigneeId limits the assignee options to one employee. */
export const agentReferenceData = async (organizationId: string, onlyAssigneeId?: string) => {
  const [countries, colleges, agents, states, branches, admissionEmployees, studentStatuses] = await Promise.all([
    tenantPrisma.country.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    tenantPrisma.college.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    tenantPrisma.agent.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, company: true, handledBy: true, countryId: true, collegeId: true } }),
    tenantPrisma.state.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, countryId: true } }),
    tenantPrisma.branch.findMany({ where: { organizationId, isActive: true }, orderBy: { branchName: "asc" }, select: { id: true, branchName: true, stateId: true } }),
    tenantPrisma.user.findMany({ where: { organizationId, role: "ADMISSION", status: "ACTIVE", ...(onlyAssigneeId ? { id: onlyAssigneeId } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    studentStatusOptions(organizationId),
  ]);
  return { countries, colleges, agents, states, branches, admissionEmployees, studentStatuses };
};

export const writeAgentAudit = (tx: Prisma.TransactionClient, organizationId: string,
  context: AgentAuditContext, action: string, recordId: string, metadata?: Record<string, unknown>) =>
  tx.auditLog.create({ data: {
    organizationId, actorUserId: context.actorUserId, action, recordType: "Agent", recordId,
    metadata: { ...metadata, actorRole: context.actorRole } as never, ipAddress: context.ipAddress, userAgent: context.userAgent,
  } });

export const createAgent = async (organizationId: string, input: AgentInput, context: AgentAuditContext) => {
  await validateReferences(organizationId, input);
  return tenantTransaction(organizationId, async (tx) => {
    const agent = await tx.agent.create({ data: { ...input, organizationId }, select: agentSelect });
    await writeAgentAudit(tx, organizationId, context, "agent.created", agent.id);
    return { ...agent, studentCount: 0, cancelledCount: 0 };
  });
};

export const updateAgent = async (organizationId: string, id: string, input: Partial<AgentInput>, context: AgentAuditContext) => {
  await validateReferences(organizationId, input);
  return tenantTransaction(organizationId, async (tx) => {
    const current = await tx.agent.findFirst({ where: { id, organizationId }, select: { id: true } });
    if (!current) return null;
    const agent = await tx.agent.update({ where: { id, organizationId }, data: input, select: agentSelect });
    await writeAgentAudit(tx, organizationId, context, "agent.updated", id, { fields: Object.keys(input).sort() });
    return { ...agent, studentCount: 0, cancelledCount: 0 };
  });
};

export const setAgentStatus = (organizationId: string, id: string, isActive: boolean, context: AgentAuditContext) =>
  tenantTransaction(organizationId, async (tx) => {
    const current = await tx.agent.findFirst({ where: { id, organizationId }, select: { id: true, isActive: true } });
    if (!current) return null;
    if (current.isActive === isActive)
      return tx.agent.findFirst({ where: { id, organizationId }, select: agentSelect }).then((agent) => agent && ({ ...agent, studentCount: 0, cancelledCount: 0 }));
    const agent = await tx.agent.update({ where: { id, organizationId }, data: { isActive }, select: agentSelect });
    await writeAgentAudit(tx, organizationId, context, isActive ? "agent.activated" : "agent.deactivated", id, { isActive });
    return { ...agent, studentCount: 0, cancelledCount: 0 };
  });

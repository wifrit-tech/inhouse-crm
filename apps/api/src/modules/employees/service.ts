import { z } from "zod";
import { ASSIGNABLE_ROLES } from "@crm/shared";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";

/** Everyone who counts as an employee. Student and YouTuber logins do not. */
export const EMPLOYEE_ROLES = ["CRM_ORGANIZATION_ADMIN", ...ASSIGNABLE_ROLES] as const;

export const employeeDirectoryRoleSchema = z.enum(EMPLOYEE_ROLES);

export const employeeDirectoryStatusSchema = z.enum([
  "INVITED",
  "ACTIVE",
  "DISABLED",
]);

export const employeeDirectoryQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().min(1).max(200).optional(),
    role: employeeDirectoryRoleSchema.optional(),
    status: employeeDirectoryStatusSchema.optional(),
  })
  .strict();

export type EmployeeDirectoryQuery = z.infer<
  typeof employeeDirectoryQuerySchema
>;

export const employeeDirectorySelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  customRole: { select: { id: true, name: true, code: true } },
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const buildAdmissionAssigneeWhere = (organizationId: string) => ({
  organizationId,
  role: "ADMISSION" as const,
  status: "ACTIVE" as const,
  studentProfile: { is: null },
});

export const listAdmissionAssignees = async (organizationId: string) =>
  tenantPrisma.user.findMany({
    where: buildAdmissionAssigneeWhere(organizationId),
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      _count: { select: { collegeAccess: true } },
    },
  });

export const buildEmployeeDirectoryWhere = (
  organizationId: string,
  filters: EmployeeDirectoryQuery,
) => ({
  organizationId,
  deletedAt: null,
  // Student and YouTuber logins are not employees.
  role: { in: [...EMPLOYEE_ROLES] },
  studentProfile: { is: null },
  ...(filters.role ? { role: filters.role } : {}),
  ...(filters.status ? { status: filters.status } : {}),
  ...(filters.search
    ? {
        OR: [
          { name: { contains: filters.search, mode: "insensitive" as const } },
          { email: { contains: filters.search, mode: "insensitive" as const } },
        ],
      }
    : {}),
});

export const listOrganizationEmployees = async (
  organizationId: string,
  actorUserId: string,
  filters: EmployeeDirectoryQuery,
) => {
  const actor = await tenantPrisma.user.findFirst({
    where: {
      id: actorUserId,
      organizationId,
      status: "ACTIVE",
    },
    select: { role: true },
  });

  if (!actor)
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Your session is no longer active. Please sign in again.",
    );

  const where = buildEmployeeDirectoryWhere(organizationId, filters);
  const [employees, total] = await Promise.all([
    tenantPrisma.user.findMany({
      where,
      select: employeeDirectorySelect,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (filters.page - 1) * filters.limit,
      take: filters.limit,
    }),
    tenantPrisma.user.count({ where }),
  ]);

  return {
    employees,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};

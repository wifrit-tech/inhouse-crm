import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { MAX_ADMISSION_COLLEGES_PER_EMPLOYEE } from "@crm/shared";
import { handoffVerifiedStudent } from "../admissions/payment-handoff.js";

const collegeFields = {
  name: z.string().trim().min(1).max(200),
  code: z.string().trim().max(80).nullable().optional(),
  city: z.string().trim().min(1).max(120),
  country: z.string().trim().min(1).max(120),
  state: z.string().trim().min(1).max(120).nullable().optional(),
  /** SELF: direct admissions. OTHER: through a mediator. */
  collegeType: z.enum(["SELF", "OTHER"]).nullable().optional(),
};
const countryIdField = { countryId: z.string().trim().min(1).optional() };

export const collegeCreateSchema = z.object({ ...collegeFields, ...countryIdField }).strict();
export const internalCollegeCreateSchema = z.object({ ...collegeFields, countryId: z.string().trim().min(1) }).strict();
export const collegeUpdateSchema = z
  .object({ ...collegeFields, ...countryIdField })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Provide at least one college field to update.");
export const collegeListQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(120).optional(),
    includeInactive: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  })
  .strict();

export const assertAdmissionCollegeCapacity = (currentCount: number) => {
  if (currentCount >= MAX_ADMISSION_COLLEGES_PER_EMPLOYEE)
    throw new ApiError(409, "ADMISSION_COLLEGE_LIMIT", `An Admission employee can access up to ${MAX_ADMISSION_COLLEGES_PER_EMPLOYEE} colleges. Remove an existing assignment before adding another.`);
};

export type CollegeCreate = z.infer<typeof collegeCreateSchema>;
export type InternalCollegeCreate = z.infer<typeof internalCollegeCreateSchema>;
export type CollegeUpdate = z.infer<typeof collegeUpdateSchema>;
export type CollegeListQuery = z.infer<typeof collegeListQuerySchema>;

export const collegeSelect = {
  id: true,
  name: true,
  code: true,
  city: true,
  country: true,
  countryId: true,
  state: true,
  collegeType: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const buildCollegeWhere = (
  organizationId: string,
  filters: CollegeListQuery,
) => ({
  organizationId,
  ...(filters.includeInactive ? {} : { isActive: true }),
  ...(filters.search
    ? {
        OR: [
          { name: { contains: filters.search, mode: "insensitive" as const } },
          { code: { contains: filters.search, mode: "insensitive" as const } },
          { city: { contains: filters.search, mode: "insensitive" as const } },
          { country: { contains: filters.search, mode: "insensitive" as const } },
        ],
      }
    : {}),
});

export const buildCollegeDuplicateWhere = (
  organizationId: string,
  name: string,
  city: string,
  excludeId?: string,
) => ({
  organizationId,
  name: { equals: name, mode: "insensitive" as const },
  city: { equals: city, mode: "insensitive" as const },
  ...(excludeId ? { id: { not: excludeId } } : {}),
});

export const assertCollegeNameAndCityAvailable = async (
  tx: PrismaClient,
  organizationId: string,
  name: string,
  city: string,
  excludeId?: string,
) => {
  const duplicate = await tx.college.findFirst({
    where: buildCollegeDuplicateWhere(organizationId, name, city, excludeId),
    select: { id: true },
  });
  if (duplicate) {
    throw new ApiError(409, "CONFLICT", "A college with this name and city already exists in your organization.");
  }
};

export const activeCountry = async (tx: PrismaClient, countryId: string) => {
  const country = await tx.country.findFirst({
    where: { id: countryId, isActive: true },
    select: { name: true },
  });
  if (!country) throw new ApiError(400, "VALIDATION_ERROR", "Choose an active country from the list.");
  return country;
};

export const buildCollegeCreateData = (
  organizationId: string,
  input: CollegeCreate | InternalCollegeCreate,
  countryName?: string,
) => ({
  ...input,
  ...(countryName ? { country: countryName } : {}),
  organizationId,
});

export const listColleges = (
  organizationId: string,
  filters: CollegeListQuery,
) =>
  tenantPrisma.college.findMany({
    where: buildCollegeWhere(organizationId, filters),
    select: collegeSelect,
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });

export const getCollege = (organizationId: string, id: string) =>
  tenantPrisma.college.findFirst({
    where: { id, organizationId },
    select: collegeSelect,
  });

type AuditContext = {
  actorUserId: string;
  ipAddress?: string;
  userAgent?: string;
};
type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];

const writeCollegeAudit = (
  tx: PrismaClient,
  organizationId: string,
  context: AuditContext,
  action: string,
  recordId: string,
  metadata?: Record<string, string>,
) =>
  tx.auditLog.create({
    data: {
      organizationId,
      actorUserId: context.actorUserId,
      action,
      recordType: "College",
      recordId,
      metadata: metadata as never,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    },
  });

export const createCollege = (
  organizationId: string,
  input: CollegeCreate | InternalCollegeCreate,
  context: AuditContext,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const country = input.countryId ? await activeCountry(tx, input.countryId) : null;
    await assertCollegeNameAndCityAvailable(tx, organizationId, input.name, input.city);
    const college = await tx.college.create({
      data: buildCollegeCreateData(organizationId, input, country?.name),
      select: collegeSelect,
    });
    await writeCollegeAudit(tx, organizationId, context, "college.created", college.id);
    return college;
  });

export const updateCollege = (
  organizationId: string,
  id: string,
  input: CollegeUpdate,
  context: AuditContext,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const current = await tx.college.findFirst({
      where: { id, organizationId },
      select: { id: true, name: true, city: true },
    });
    if (!current) return null;
    const country = input.countryId ? await activeCountry(tx, input.countryId) : null;
    const name = input.name ?? current.name;
    const city = input.city ?? current.city;
    await assertCollegeNameAndCityAvailable(tx, organizationId, name, city, id);
    const college = await tx.college.update({
      where: { id, organizationId },
      data: { ...input, ...(country ? { country: country.name } : {}) },
      select: collegeSelect,
    });
    await writeCollegeAudit(
      tx,
      organizationId,
      context,
      "college.updated",
      id,
      { fields: Object.keys(input).sort().join(",") },
    );
    return college;
  });

export const deactivateCollege = (
  organizationId: string,
  id: string,
  context: AuditContext,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const current = await tx.college.findFirst({
      where: { id, organizationId },
      select: { ...collegeSelect },
    });
    if (!current) return null;
    if (!current.isActive) return current;
    const college = await tx.college.update({
      where: { id, organizationId },
      data: { isActive: false },
      select: collegeSelect,
    });
    await writeCollegeAudit(tx, organizationId, context, "college.deactivated", id);
    return college;
  });

export const listCollegeEmployees = async (
  organizationId: string,
  collegeId: string,
) => {
  const college = await tenantPrisma.college.findFirst({
    where: { id: collegeId, organizationId },
    select: { id: true },
  });
  if (!college) return null;
  return tenantPrisma.employeeCollegeAccess.findMany({
    where: { organizationId, collegeId },
    orderBy: [{ createdAt: "asc" }, { employeeId: "asc" }],
    select: {
      employeeId: true,
      createdAt: true,
      employee: { select: { id: true, name: true, role: true } },
    },
  });
};

export const assignEmployeeToCollegeInTransaction = async (
  tx: Tx,
  organizationId: string,
  collegeId: string,
  employeeId: string,
  context: AuditContext,
) => {
    const college = await tx.college.findFirst({
      where: { id: collegeId, organizationId },
      select: { id: true, isActive: true },
    });
    if (!college) throw new ApiError(404, "NOT_FOUND", "The requested college was not found.");
    if (!college.isActive)
      throw new ApiError(409, "COLLEGE_INACTIVE", "Employee access cannot be assigned to an inactive college.");
    const employee = await tx.user.findFirst({
      where: { id: employeeId, organizationId, status: "ACTIVE", role: "ADMISSION" },
      select: { id: true },
    });
    if (!employee) throw new ApiError(404, "NOT_FOUND", "The requested active Admission employee was not found.");
    // Serialize assignments for this employee so concurrent requests cannot exceed the cap.
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "User"
      WHERE "id" = ${employeeId} AND "organizationId" = ${organizationId}
      FOR UPDATE
    `;
    const key = { organizationId, employeeId, collegeId };
    const existing = await tx.employeeCollegeAccess.findUnique({
      where: { organizationId_employeeId_collegeId: key },
    });
    if (existing) {
      await assignUnassignedCollegeApplications(tx, organizationId, collegeId, context.actorUserId);
      return { access: existing, created: false };
    }
    const assignedCollegeCount = await tx.employeeCollegeAccess.count({
      where: { organizationId, employeeId },
    });
    assertAdmissionCollegeCapacity(assignedCollegeCount);
    const access = await tx.employeeCollegeAccess.create({
      data: key,
    });
    await tx.employeeCollegeAccessHistory.create({
      data: { organizationId, employeeId, collegeId, changedById: context.actorUserId, action: "ASSIGNED" },
    });
    await writeCollegeAudit(
      tx,
      organizationId,
      context,
      "college.employee_assigned",
      collegeId,
      { employeeId },
    );
    await assignUnassignedCollegeApplications(tx, organizationId, collegeId, context.actorUserId);
    return { access, created: true };
};

const assignUnassignedCollegeApplications = async (
  tx: Tx,
  organizationId: string,
  collegeId: string,
  actorUserId: string,
) => {
  const applications = await tx.collegeApplication.findMany({
    where: {
      organizationId,
      collegeId,
      withdrawnAt: null,
      assignedToId: null,
      student: {
        cancelledAt: null,
        payments: { some: { stage: "REGISTRATION", status: "VERIFIED" } },
      },
    },
    select: { studentId: true },
    distinct: ["studentId"],
  });
  for (const { studentId } of applications)
    await handoffVerifiedStudent(tx, { organizationId, studentId, actorUserId });
};

export const assignEmployeeToCollege = (
  organizationId: string,
  collegeId: string,
  employeeId: string,
  context: AuditContext,
) => tenantTransaction(organizationId, (tx) => assignEmployeeToCollegeInTransaction(tx, organizationId, collegeId, employeeId, context));

export const removeEmployeeFromCollege = (
  organizationId: string,
  collegeId: string,
  employeeId: string,
  context: AuditContext,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const key = { organizationId, employeeId, collegeId };
    const existing = await tx.employeeCollegeAccess.findUnique({ where: { organizationId_employeeId_collegeId: key } });
    if (!existing) return false;
    const deleted = await tx.employeeCollegeAccess.deleteMany({ where: key });
    if (deleted.count === 0) return false;
    await tx.employeeCollegeAccessHistory.create({
      data: { organizationId, employeeId, collegeId, changedById: context.actorUserId, action: "REMOVED" },
    });
    await writeCollegeAudit(
      tx,
      organizationId,
      context,
      "college.employee_access_removed",
      collegeId,
      { employeeId },
    );
    return true;
  });

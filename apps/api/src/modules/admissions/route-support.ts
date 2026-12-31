import type { Request, RequestHandler } from "express";
import { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";

export const asyncRoute =
  (handler: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
const auth = (req: Request) => (req as AuthRequest).auth!;
const internalOnly = (req: Request) => {
  if ((req as AuthRequest).workspaceType !== "INTERNAL")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Admissions are only available in Internal CRM.",
    );
};
export const account = async (req: Request, roles?: string[]) => {
  internalOnly(req);
  const a = auth(req);
  const user = await tenantPrisma.user.findFirst({
    where: { id: a.userId, organizationId: a.organizationId, status: "ACTIVE" },
    select: { id: true, role: true, customRole: { select: { active: true } } },
  });
  if (!user || (roles && !roles.includes(user.role)))
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You cannot access admission records.",
    );
  return {
    ...a,
    role: user.role,
    customRoleActive: Boolean(user.customRole?.active),
    isAdmin: user.role === "CRM_ORGANIZATION_ADMIN",
  };
};
export const admissionEmployee = async (
  req: Request,
  allowStudentWriter = false,
) => {
  const a = await account(
    req,
    allowStudentWriter ? undefined : ["ADMISSION", "CRM_ORGANIZATION_ADMIN"],
  );
  const eligibleForApplicationPermission =
    a.role === "ADMISSION" || a.isAdmin;
  const manageScope = !eligibleForApplicationPermission
    ? "NONE"
    : a.isAdmin
      ? "ALL"
      : await getUserEffectivePermissionScope(
          tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
          a.organizationId,
          a.userId,
          "applications:manage",
        );
  const studentWriteScope = allowStudentWriter
    ? await getUserEffectivePermissionScope(
        tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
        a.organizationId,
        a.userId,
        "students:write",
      )
    : "NONE";
  if (
    !a.isAdmin &&
    manageScope === "NONE" &&
    studentWriteScope === "NONE"
  )
    throw new ApiError(403, "FORBIDDEN", "You cannot access admission records.");
  const canAssign = a.isAdmin;
  const canUpdateAssignedCollege =
    a.role !== "ADMISSION" && studentWriteScope !== "NONE";
  return { ...a, canAssign, canUpdateAssignedCollege };
};
export const organizationAdmin = async (req: Request) => {
  const a = await admissionEmployee(req);
  if (!a.canAssign)
    throw new ApiError(
      403,
      "FORBIDDEN",
      "The applications:manage ALL permission is required to assign applications.",
    );
  return a;
};

export const statusSchema = z
  .object({
    status: z.enum([
      "CREATED",
      "DOCUMENTS_PENDING",
      "READY_FOR_SUBMISSION",
      "APPLIED",
      "UNDER_COLLEGE_REVIEW",
      "ADMISSION_LETTER_RECEIVED",
      "REJECTED",
      "ON_HOLD",
    ]),
    remarks: z.string().trim().max(2000).optional(),
  })
  .strict();
export const examSchema = z
  .object({
    examTypeId: z.string().trim().min(1).nullable().optional(),
    examAt: z.string().datetime().nullable().optional(),
    examModeId: z.string().trim().min(1).nullable().optional(),
    examStatus: z.enum([
      "PENDING",
      "SCHEDULED",
      "COMPLETED",
      "PASSED",
      "FAILED",
      "RESCHEDULED",
      "NOT_REQUIRED",
    ]),
    result: z.string().trim().max(500).nullable().optional(),
    remarks: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();
export const travelStatusSchema = z
  .object({
    status: z.enum([
      "PENDING",
      "APPLIED",
      "UNDER_PROCESSING",
      "RECEIVED",
      "REJECTED",
      "ON_HOLD",
    ]),
  })
  .strict();
/** Left out means unchanged; null clears the value. */
export const invitationUpdateSchema = travelStatusSchema.extend({ entryDate: z.string().date().nullable().optional() });
/** `receivedOn` is the visa entry date. Without it the date stays, or becomes today when the visa was just received. */
export const visaUpdateSchema = travelStatusSchema.extend({ receivedOn: z.string().date().nullable().optional() });
export const ticketSchema = z
  .object({
    airline: z.string().trim().min(1).max(120),
    flightNumber: z.string().trim().min(1).max(80),
    fromAirport: z.string().trim().min(1).max(120),
    toAirport: z.string().trim().min(1).max(120),
    departureAt: z.string().datetime(),
    ticketRef: z.string().trim().min(1).max(120),
    status: z.enum([
      "PENDING",
      "BOOKING_IN_PROGRESS",
      "BOOKED",
      "CANCELLED",
      "RESCHEDULED",
    ]),
  })
  .strict();

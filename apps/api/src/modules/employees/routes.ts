import { Router } from "express";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { tenantPrisma } from "../../lib/prisma.js";
import {
  listAdmissionAssignees,
  employeeDirectoryQuerySchema,
  listOrganizationEmployees,
} from "./service.js";

export const employeeDirectoryRouter = Router();

employeeDirectoryRouter.get("/", withTenant("users:manage"), async (req, res) => {
  const parsed = employeeDirectoryQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    sendError(
      req,
      res,
      400,
      "VALIDATION_ERROR",
      "Please provide valid employee list filters.",
      parsed.error.issues.map((issue) => ({
        field: issue.path.map(String).join(".") || "query",
        message: issue.message,
      })),
    );
    return;
  }

  const auth = (req as AuthRequest).auth!;
  const result = await listOrganizationEmployees(
    auth.organizationId,
    auth.userId,
    parsed.data,
  );

  sendResponse(
    res,
    200,
    result.employees.length
      ? "Organization employees retrieved successfully."
      : "No employees match the requested filters.",
    result.employees,
    result.pagination,
  );
});

employeeDirectoryRouter.get("/admission-assignees", withTenant("applications:manage"), async (req, res) => {
  const auth = (req as AuthRequest).auth!;
  const manager = await tenantPrisma.user.findFirst({ where: { id: auth.userId, organizationId: auth.organizationId, status: "ACTIVE" }, select: { role: true } });
  if (manager?.role !== "CRM_ORGANIZATION_ADMIN" || req.recordScope !== "ALL") {
    sendError(req, res, 403, "FORBIDDEN", "Only an Organization Admin can manage Admission assignments.");
    return;
  }
  const employees = await listAdmissionAssignees(auth.organizationId);
  sendResponse(res, 200, "Admission employees retrieved.", employees.map(({ _count, ...employee }) => ({ ...employee, assignedCollegeCount: _count.collegeAccess })));
});

employeeDirectoryRouter.use((req, res) => {
  sendError(
    req,
    res,
    404,
    "NOT_FOUND",
    "The requested employee directory route was not found.",
  );
});

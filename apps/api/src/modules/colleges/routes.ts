import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError, sendError, errorHandler } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { tenantPrisma } from "../../lib/prisma.js";
import {
  assignEmployeeToCollege,
  collegeCreateSchema,
  collegeListQuerySchema,
  collegeUpdateSchema,
  createCollege,
  deactivateCollege,
  getCollege,
  listCollegeEmployees,
  listColleges,
  removeEmployeeFromCollege,
  updateCollege,
} from "./service.js";

export const collegeRouter = Router();

const organizationWideScope = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (req.recordScope !== "ALL") {
    sendError(
      req,
      res,
      403,
      "FORBIDDEN",
      "This action requires organization-wide college access.",
    );
    return;
  }
  next();
};

const admissionAccessAdminOnly = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const auth = (req as AuthRequest).auth!;
  void tenantPrisma.user.findFirst({
    where: { id: auth.userId, organizationId: auth.organizationId, status: "ACTIVE" },
    select: { role: true },
  }).then((user) => {
    if (user?.role !== "CRM_ORGANIZATION_ADMIN" || req.recordScope !== "ALL") {
      sendError(req, res, 403, "FORBIDDEN", "Only an Organization Admin can manage college access for Admission.");
      return;
    }
    next();
  }).catch(next);
};

const idSchema = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 128
    ? value
    : null;

const validationError = (
  req: Request,
  res: Response,
  issues: Array<{ path: PropertyKey[]; message: string }>,
) =>
  sendError(
    req,
    res,
    400,
    "VALIDATION_ERROR",
    "Please provide valid college details.",
    issues.map((issue) => ({
      field: issue.path.map(String).join(".") || "body",
      message: issue.message,
    })),
  );

const auditContext = (req: Request) => {
  const auth = (req as AuthRequest).auth!;
  return {
    actorUserId: auth.userId,
    ipAddress: req.ip,
    userAgent: req.get("user-agent") ?? undefined,
  };
};

collegeRouter.get(
  "/",
  withTenant("colleges:read"),
  organizationWideScope,
  async (req, res) => {
    const parsed = collegeListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      validationError(req, res, parsed.error.issues);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const colleges = await listColleges(organizationId, parsed.data);
    sendResponse(res, 200, "Colleges retrieved successfully.", colleges, {
      count: colleges.length,
    });
  },
);

collegeRouter.get(
  "/:id/employees",
  withTenant("colleges:read"),
  organizationWideScope,
  admissionAccessAdminOnly,
  async (req, res) => {
    const collegeId = idSchema(req.params.id);
    if (!collegeId) {
      validationError(req, res, [
        { path: ["id"], message: "Please provide a valid college ID." },
      ]);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const employees = await listCollegeEmployees(organizationId, collegeId);
    if (!employees) {
      sendError(
        req,
        res,
        404,
        "NOT_FOUND",
        "The requested college was not found.",
      );
      return;
    }
    sendResponse(
      res,
      200,
      "College employees retrieved successfully.",
      employees,
      { count: employees.length },
    );
  },
);

collegeRouter.get(
  "/:id",
  withTenant("colleges:read"),
  organizationWideScope,
  async (req, res) => {
    const collegeId = idSchema(req.params.id);
    if (!collegeId) {
      validationError(req, res, [
        { path: ["id"], message: "Please provide a valid college ID." },
      ]);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const college = await getCollege(organizationId, collegeId);
    if (!college) {
      sendError(
        req,
        res,
        404,
        "NOT_FOUND",
        "The requested college was not found.",
      );
      return;
    }
    sendResponse(res, 200, "College retrieved successfully.", college);
  },
);

collegeRouter.post(
  "/",
  withTenant("colleges:manage"),
  organizationWideScope,
  async (req, res) => {
    const parsed = collegeCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      validationError(req, res, parsed.error.issues);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const college = await createCollege(
      organizationId,
      parsed.data,
      auditContext(req),
    );
    sendResponse(res, 201, "College created successfully.", college);
  },
);

collegeRouter.patch(
  "/:id/deactivate",
  withTenant("colleges:manage"),
  organizationWideScope,
  async (req, res) => {
    const collegeId = idSchema(req.params.id);
    if (!collegeId) {
      validationError(req, res, [
        { path: ["id"], message: "Please provide a valid college ID." },
      ]);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const college = await deactivateCollege(
      organizationId,
      collegeId,
      auditContext(req),
    );
    if (!college) {
      sendError(
        req,
        res,
        404,
        "NOT_FOUND",
        "The requested college was not found.",
      );
      return;
    }
    sendResponse(res, 200, "College deactivated successfully.", college);
  },
);

collegeRouter.patch(
  "/:id",
  withTenant("colleges:manage"),
  organizationWideScope,
  async (req, res) => {
    const collegeId = idSchema(req.params.id);
    if (!collegeId) {
      validationError(req, res, [
        { path: ["id"], message: "Please provide a valid college ID." },
      ]);
      return;
    }
    const parsed = collegeUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      validationError(req, res, parsed.error.issues);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const college = await updateCollege(
      organizationId,
      collegeId,
      parsed.data,
      auditContext(req),
    );
    if (!college) {
      sendError(
        req,
        res,
        404,
        "NOT_FOUND",
        "The requested college was not found.",
      );
      return;
    }
    sendResponse(res, 200, "College updated successfully.", college);
  },
);

collegeRouter.post(
  "/:id/employees/:employeeId",
  withTenant("colleges:manage"),
  organizationWideScope,
  admissionAccessAdminOnly,
  async (req, res) => {
    const collegeId = idSchema(req.params.id);
    const employeeId = idSchema(req.params.employeeId);
    if (!collegeId || !employeeId) {
      validationError(req, res, [
        {
          path: [!collegeId ? "id" : "employeeId"],
          message: "Please provide valid college and employee IDs.",
        },
      ]);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const result = await assignEmployeeToCollege(
      organizationId,
      collegeId,
      employeeId,
      auditContext(req),
    );
    sendResponse(
      res,
      result.created ? 201 : 200,
      result.created
        ? "Employee assigned to college."
        : "Employee already has access to this college.",
      result.access,
    );
  },
);

collegeRouter.delete(
  "/:id/employees/:employeeId",
  withTenant("colleges:manage"),
  organizationWideScope,
  admissionAccessAdminOnly,
  async (req, res) => {
    const collegeId = idSchema(req.params.id);
    const employeeId = idSchema(req.params.employeeId);
    if (!collegeId || !employeeId) {
      validationError(req, res, [
        {
          path: [!collegeId ? "id" : "employeeId"],
          message: "Please provide valid college and employee IDs.",
        },
      ]);
      return;
    }
    const { organizationId } = (req as AuthRequest).auth!;
    const removed = await removeEmployeeFromCollege(
      organizationId,
      collegeId,
      employeeId,
      auditContext(req),
    );
    if (!removed) {
      sendError(
        req,
        res,
        404,
        "NOT_FOUND",
        "The employee does not have access to this college.",
      );
      return;
    }
    sendResponse(res, 200, "Employee college access removed.", null);
  },
);

collegeRouter.use((req, res) => {
  sendError(
    req,
    res,
    404,
    "NOT_FOUND",
    "The requested college route was not found.",
  );
});

collegeRouter.use(
  (error: unknown, req: Request, res: Response, next: NextFunction) => {
    if (error instanceof ApiError) {
      sendError(
        req,
        res,
        error.status,
        error.reason,
        error.message,
        error.issues,
      );
      return;
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      sendError(
        req,
        res,
        409,
        "CONFLICT",
        "A college with this name already exists in the organization.",
      );
      return;
    }
    errorHandler(error, req, res, next);
  },
);

import type { ErrorRequestHandler, Response } from "express";
import { ZodError } from "zod";
import { ApiError } from "../../lib/errors.js";

type LeadFailure = {
  success: false;
  message: string;
  code: string;
  errors?: Array<{ field: string; message: string }>;
  existingLeadId?: string;
};

export class LeadApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly errors?: Array<{ field: string; message: string }>,
    public readonly existingLeadId?: string,
  ) {
    super(message);
    this.name = "LeadApiError";
  }
}

export const sendLeadSuccess = <T>(
  res: Response,
  status: number,
  message: string,
  data: T,
) => res.status(status).json({ success: true, message, data });

export const sendLeadFailure = (
  res: Response,
  status: number,
  body: LeadFailure,
) => res.status(status).json(body);

const validationErrors = (error: ZodError) =>
  error.issues.map((issue) => ({
    field: issue.path.join(".") || "request",
    message: issue.message,
  }));

const prismaCode = (error: unknown) => {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as { code?: unknown; meta?: { code?: unknown } };
  return {
    code: typeof candidate.code === "string" ? candidate.code : undefined,
    databaseCode:
      typeof candidate.meta?.code === "string" ? candidate.meta.code : undefined,
  };
};

export const leadErrorHandler: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  next,
) => {
  if (res.headersSent) return next(error);

  if (error instanceof LeadApiError) {
    sendLeadFailure(res, error.status, {
      success: false,
      message: error.message,
      code: error.code,
      ...(error.errors ? { errors: error.errors } : {}),
      ...(error.existingLeadId ? { existingLeadId: error.existingLeadId } : {}),
    });
    return;
  }

  if (error instanceof ZodError) {
    sendLeadFailure(res, 400, {
      success: false,
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      errors: validationErrors(error),
    });
    return;
  }

  if (
    error instanceof SyntaxError &&
    "status" in error &&
    error.status === 400
  ) {
    sendLeadFailure(res, 400, {
      success: false,
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      errors: [{ field: "body", message: "Request body must be valid JSON" }],
    });
    return;
  }

  if (error instanceof ApiError) {
    const status = error.status;
    sendLeadFailure(res, status, {
      success: false,
      message:
        status === 401
          ? "Authentication required"
          : status === 403
            ? "You do not have permission to perform this action"
            : error.message,
      code:
        status === 401
          ? "UNAUTHORIZED"
          : status === 403
            ? "FORBIDDEN"
            : error.reason,
    });
    return;
  }

  const dbError = prismaCode(error);
  if (dbError?.code === "P2002") {
    sendLeadFailure(res, 409, {
      success: false,
      message: "Lead already exists with this phone/email",
      code: "DUPLICATE_LEAD",
    });
    return;
  }
  if (dbError?.code === "P2003") {
    sendLeadFailure(res, 400, {
      success: false,
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      errors: [{ field: "reference", message: "Referenced record is invalid" }],
    });
    return;
  }
  if (dbError?.code === "P2025") {
    sendLeadFailure(res, 404, {
      success: false,
      message: "Lead not found",
      code: "LEAD_NOT_FOUND",
    });
    return;
  }
  if (
    dbError?.databaseCode === "42501" ||
    (error instanceof Error && /row-level security|permission denied/i.test(error.message))
  ) {
    sendLeadFailure(res, 403, {
      success: false,
      message: "You do not have permission to perform this action",
      code: "FORBIDDEN",
    });
    return;
  }

  console.error("Leads API request failed", error);
  sendLeadFailure(res, 500, {
    success: false,
    message: "Something went wrong. Please try again later",
    code: "INTERNAL_SERVER_ERROR",
  });
};

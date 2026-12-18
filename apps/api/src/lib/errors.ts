import type { NextFunction, Request, Response } from "express";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly reason: string,
    message: string,
    public readonly issues?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const sendError = (
  req: Request,
  res: Response,
  status: number,
  reason: string,
  message: string,
  issues?: unknown,
) =>
  res.status(status).json({
    timestamp: new Date().toISOString(),
    status,
    error: reason,
    message,
    path: req.originalUrl,
    ...(issues === undefined ? {} : { issues }),
  });

export const errorHandler = (
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (error instanceof ApiError) {
    sendError(req, res, error.status, error.reason, error.message, error.issues);
    return;
  }
  console.error("API request failed", error instanceof Error ? error.message : "unknown error");
  sendError(req, res, 500, "INTERNAL_SERVER_ERROR", "An unexpected error occurred.");
};

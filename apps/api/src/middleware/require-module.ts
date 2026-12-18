import type { NextFunction, Request, Response } from "express";
import { sendError } from "../lib/errors.js";
import { isWorkspaceModuleEnabled, type WorkspaceModule } from "../lib/workspace-modules.js";
import type { AuthRequest } from "./require-auth.js";

export const requireModule =
  (moduleName: WorkspaceModule) =>
  (req: Request, res: Response, next: NextFunction) => {
    const authRequest = req as AuthRequest;
    if (!authRequest.auth?.organizationId) {
      sendError(
        req,
        res,
        401,
        "UNAUTHORIZED",
        "Your session has expired. Please log in again.",
      );
      return;
    }
    if (!isWorkspaceModuleEnabled(authRequest.workspaceType, moduleName)) {
      sendError(
        req,
        res,
        404,
        "MODULE_NOT_FOUND",
        "The requested resource was not found.",
      );
      return;
    }
    next();
  };

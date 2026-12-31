import type { NextFunction, Request, Response } from "express";
import { ACCESS_COOKIE } from "../lib/cookies.js";
import { tenantTransaction } from "../lib/prisma.js";
import { verifyAccessToken, type AccessClaims } from "../lib/tokens.js";
import { sendError } from "../lib/errors.js";
import { isYouTuberApiAllowed } from "./youtuber-role-boundary.js";
export type AuthRequest = Request & {
  auth?: AccessClaims;
  workspaceType?: string;
};
export type AuthFailureHandler = (
  req: Request,
  res: Response,
  status: number,
  reason: string,
  message: string,
) => void;
export const requireAuth = (
  req: Request,
  res: Response,
  next: NextFunction,
  onFailure: AuthFailureHandler = sendError,
) => {
  void (async () => {
    try {
      const token = req.cookies?.[ACCESS_COOKIE];
      if (!token) {
        onFailure(
          req,
          res,
          401,
          "ACCESS_TOKEN_EXPIRED",
          "Your access session has expired.",
        );
        return;
      }
      let claims: AccessClaims;
      try {
        claims = verifyAccessToken(token);
      } catch (error) {
        if (error instanceof Error && error.name === "TokenExpiredError") {
          onFailure(req, res, 401, "ACCESS_TOKEN_EXPIRED", "Your access session has expired.");
          return;
        }
        onFailure(
          req,
          res,
          401,
          "UNAUTHORIZED",
          "Authentication token is missing or invalid.",
        );
        return;
      }
      let session;
      try {
        session = await tenantTransaction(claims.organizationId, (tx) =>
          tx.refreshToken.findFirst({
            where: {
              familyId: claims.sessionId,
              userId: claims.userId,
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
            select: {
              id: true,
              user: {
                select: {
                  status: true,
                  role: true,
                  organization: { select: { status: true, workspaceType: true } },
                },
              },
            },
          }),
        );
      } catch (error) {
        next(error);
        return;
      }
      if (
        !session ||
        session.user.status !== "ACTIVE" ||
        session.user.organization.status !== "ACTIVE"
      ) {
        onFailure(
          req,
          res,
          401,
          "UNAUTHORIZED",
          "Your session has expired. Please log in again.",
        );
        return;
      }
      if (session.user.role === "YOUTUBER" && !isYouTuberApiAllowed(req.method, req.originalUrl.split("?")[0] ?? req.path)) {
        onFailure(req, res, 403, "FORBIDDEN", "This area is for staff. YouTubers can use their own dashboard.");
        return;
      }
      (req as AuthRequest).auth = claims;
      (req as AuthRequest).workspaceType = session.user.organization.workspaceType;
      next();
    } catch (error) {
      if (error instanceof Error && error.name === "TokenExpiredError") {
        onFailure(req, res, 401, "ACCESS_TOKEN_EXPIRED", "Your access session has expired.");
        return;
      }
      onFailure(
        req,
        res,
        401,
        "UNAUTHORIZED",
        "Authentication token is missing or invalid.",
      );
    }
  })().catch(next);
};

import type { NextFunction, Request, Response } from "express";
import { PLATFORM_ACCESS_COOKIE } from "../lib/cookies.js";
import { prisma } from "../lib/prisma.js";
import { verifyPlatformAccessToken, type PlatformAccessClaims } from "../lib/tokens.js";
import { sendError } from "../lib/errors.js";

export type PlatformAuthRequest = Request & { platformAuth?: PlatformAccessClaims };

export const requirePlatformAuth = (req: Request, res: Response, next: NextFunction) => {
  void (async () => {
    try {
      const token = req.cookies?.[PLATFORM_ACCESS_COOKIE];
      if (!token) {
        sendError(req, res, 401, "ACCESS_TOKEN_EXPIRED", "Your access session has expired.");
        return;
      }
      const claims = verifyPlatformAccessToken(token);
      const session = await prisma.platformSession.findFirst({
        where: {
          familyId: claims.sessionId,
          platformAdminId: claims.platformAdminId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          platformAdmin: { status: "ACTIVE" },
        },
        select: { id: true },
      });
      if (!session) {
        sendError(req, res, 401, "UNAUTHORIZED", "Your session has expired. Please log in again.");
        return;
      }
      (req as PlatformAuthRequest).platformAuth = claims;
      next();
    } catch (error) {
      if (error instanceof Error && error.name === "TokenExpiredError") {
        sendError(req, res, 401, "ACCESS_TOKEN_EXPIRED", "Your access session has expired.");
        return;
      }
      sendError(req, res, 401, "UNAUTHORIZED", "Authentication token is missing or invalid.");
    }
  })().catch(next);
};

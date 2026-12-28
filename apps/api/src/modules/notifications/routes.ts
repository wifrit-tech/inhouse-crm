import { Router, type Request, type RequestHandler } from "express";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendResponse } from "../../lib/response.js";
import * as service from "./service.js";

const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
const actor = (req: Request) => (req as AuthRequest).auth!;

export const notificationRouter = Router();

notificationRouter.get(
  "/",
  withTenant(),
  asyncRoute(async (req, res) => {
    const auth = actor(req);
    sendResponse(res, 200, "Notifications retrieved.", await service.listNotifications(auth.organizationId, auth.userId));
  }),
);

notificationRouter.patch(
  "/:notificationId/read",
  withTenant(),
  asyncRoute(async (req, res) => {
    const auth = actor(req);
    sendResponse(res, 200, "Notification marked as read.", await service.markNotificationRead(auth.organizationId, auth.userId, String(req.params.notificationId)));
  }),
);

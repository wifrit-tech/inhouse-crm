import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendResponse } from "../../lib/response.js";
import { sendStudentPreview } from "../student/upload.js";
import { listAccountPayments, accountPaymentCounts, verifyPayment } from "./service.js";

const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const actor = (req: Request) => (req as AuthRequest).auth!;
export const paymentsRouter = Router();

paymentsRouter.get("/", withTenant("payments:read"), asyncRoute(async (req, res) => sendResponse(res, 200, "Payments retrieved.", await listAccountPayments(actor(req).organizationId, typeof req.query.status === "string" ? req.query.status : undefined))));
paymentsRouter.get("/counts", withTenant("payments:read"), asyncRoute(async (req, res) => sendResponse(res, 200, "Payment counts retrieved.", await accountPaymentCounts(actor(req).organizationId))));
paymentsRouter.get("/:paymentId/proof", withTenant("payments:read"), asyncRoute(async (req, res) => {
  const payment = await listAccountPayments(actor(req).organizationId);
  const row = payment.find((item) => item.id === String(req.params.paymentId));
  if (!row?.proofFileKey) return res.sendStatus(404);
  await sendStudentPreview(res, row.proofFileKey);
}));
paymentsRouter.patch("/:paymentId/verify", withTenant("payments:write"), asyncRoute(async (req, res) => {
  const parsed = z.object({ decision: z.enum(["VERIFIED", "REJECTED"]), utr: z.string().trim().max(100).optional(), reason: z.string().trim().max(2000).optional(), remarks: z.string().trim().max(2000).optional() }).strict().parse(req.body);
  const result = await verifyPayment({ organizationId: actor(req).organizationId, actorUserId: actor(req).userId, paymentId: String(req.params.paymentId), decision: parsed.decision, utr: parsed.utr, reason: parsed.reason ?? parsed.remarks });
  sendResponse(res, 200, "Registration payment review saved.", result);
}));

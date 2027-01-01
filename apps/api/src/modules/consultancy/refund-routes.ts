import type { Request, Router } from "express";
import type { z } from "zod";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { layoutMeta } from "../layouts/view.js";
import { sendStoredFile } from "../student/stored-file.js";
import { MAX_PAYMENT_PROOF_BYTES, parseSingleFile } from "../student/upload.js";
import { consultancyUser } from "./access.js";
import {
  decideRefund, findExtraPaymentFile, findRefundFile, getRefundCase, listRefunds, recordKept, recordRefund,
  refundDecisionSchema, refundKeptSchema, refundListSchema, refundPaidSchema, refundSummary, refundSummarySchema,
} from "./refunds.js";

/** Accounts and the Organization Admin have it. Who may decide and who may record is checked in refunds.ts. */
const page = withTenant("payments:write");
const param = (req: Request, name: string) => String(req.params[name]);
const parse = <T>(schema: z.ZodType<T>, value: unknown, message: string): T => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", message);
  return parsed.data;
};
const requireRecorder = ({ isAdmin }: { isAdmin: boolean }) => {
  if (isAdmin) throw new ApiError(403, "FORBIDDEN", "Organization Admins decide about extra amounts. Accounts records them.");
};

/** Refunds: money above the registration fee. */
export const addRefundRoutes = (router: Router) => {
  router.get("/refunds", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req), query = parseQuery(refundListSchema, req);
    const { rows, total } = await listRefunds(user, query);
    sendResponse(res, 200, "Refunds retrieved.", rows, { ...pageMeta(total, query), ...(await layoutMeta(req, "refunds")) });
  }));

  router.get("/refunds/summary", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    sendResponse(res, 200, "Totals retrieved.", await refundSummary(user, parseQuery(refundSummarySchema, req)));
  }));

  router.get("/refunds/students/:studentId", page, asyncRoute(async (req, res) => {
    sendResponse(res, 200, "Extra amount retrieved.", await getRefundCase(await consultancyUser(req), param(req, "studentId")));
  }));

  router.get("/refunds/students/:studentId/payments/:paymentId/file", page, asyncRoute(async (req, res) => {
    await sendStoredFile(res, await findExtraPaymentFile(await consultancyUser(req), param(req, "studentId"), param(req, "paymentId")));
  }));

  router.put("/refunds/students/:studentId/decision", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    if (!user.isAdmin) throw new ApiError(403, "FORBIDDEN", "Only your Organization Admin can decide what happens to an extra amount.");
    const input = parse(refundDecisionSchema, req.body, "Choose Refund or Keep, and write a remark of up to 500 characters.");
    sendResponse(res, 200, "Decision saved.", await decideRefund(user, param(req, "studentId"), input));
  }));

  router.post("/refunds/:refundId/paid", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    requireRecorder(user);
    const { fields, file } = await parseSingleFile(req, { maxBytes: MAX_PAYMENT_PROOF_BYTES, paymentProof: true });
    const input = parse(refundPaidSchema, fields, "Enter the refunded amount, the date it was paid (not in the future), its UTR and a note of up to 500 characters.");
    sendResponse(res, 200, "Refund recorded.", await recordRefund(user, param(req, "refundId"), input, file));
  }));

  router.post("/refunds/:refundId/kept", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    requireRecorder(user);
    sendResponse(res, 200, "Note saved.", await recordKept(user, param(req, "refundId"), parse(refundKeptSchema, req.body, "Write a note of up to 500 characters.")));
  }));

  router.get("/refunds/:refundId/file", page, asyncRoute(async (req, res) => {
    await sendStoredFile(res, await findRefundFile(await consultancyUser(req), param(req, "refundId")));
  }));
};

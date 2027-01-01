import type { Request, Router } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { pageMeta, parseQuery } from "../batches/student-routes.js";
import { layoutMeta } from "../layouts/view.js";
import { RECEIPT_PERMISSIONS } from "../payments/service.js";
import { sendStoredFile } from "../student/stored-file.js";
import { consultancyUser } from "./access.js";
import { decideReceipt, findReceiptFile, getReceipt, listReceipts, receiptDecisionSchema, receiptListSchema, receiptSummary, receiptSummarySchema } from "./student-receipts.js";

const page = withTenant(RECEIPT_PERMISSIONS);
const receiptId = (req: Request) => String(req.params.paymentId);

/** Student Receipts. Accounts opens it with payments:verify, everybody else with Verify Student Receipts. */
export const addReceiptRoutes = (router: Router) => {
  router.get("/receipts", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req), query = parseQuery(receiptListSchema, req);
    const { rows, total } = await listReceipts(user, query);
    sendResponse(res, 200, "Receipts retrieved.", rows, { ...pageMeta(total, query), ...(await layoutMeta(req, "student-receipts")) });
  }));

  router.get("/receipts/summary", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    sendResponse(res, 200, "Totals retrieved.", await receiptSummary(user, parseQuery(receiptSummarySchema, req)));
  }));

  router.get("/receipts/:paymentId", page, asyncRoute(async (req, res) => {
    sendResponse(res, 200, "Receipt retrieved.", await getReceipt(await consultancyUser(req), receiptId(req)));
  }));

  router.get("/receipts/:paymentId/file", page, asyncRoute(async (req, res) => {
    await sendStoredFile(res, await findReceiptFile(await consultancyUser(req), receiptId(req)));
  }));

  router.patch("/receipts/:paymentId", page, asyncRoute(async (req, res) => {
    const user = await consultancyUser(req);
    const parsed = receiptDecisionSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Enter the received amount and the UTR to verify, or a reason to reject. A remark can have up to 500 characters.");
    sendResponse(res, 200, "Receipt saved.", await decideReceipt(user, receiptId(req), parsed.data));
  }));
};

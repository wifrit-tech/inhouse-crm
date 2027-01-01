import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { sendResponse } from "../../lib/response.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { sendStoredFile } from "../student/stored-file.js";
import { layoutMeta } from "../layouts/view.js";
import { getOnlinePaymentDetails } from "./online-details.js";
import { parseSingleFile } from "../student/upload.js";
import { attemptQuerySchema, listPaymentAttempts } from "./attempt-list.js";
import {
  accountChangeSchema,
  accountOrderSchema,
  addReceivingAccount,
  changeReceivingAccount,
  findAccountQr,
  listReceivingAccounts,
  MAX_QR_BYTES,
  newAccountSchema,
  orderReceivingAccounts,
  saveAccountQr,
} from "./receiving-accounts.js";
import { ApiError } from "../../lib/errors.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import {
  listAccountPayments,
  accountPaymentCounts,
  canUserDecidePayment,
  verifyPayment,
} from "./service.js";

const asyncRoute =
  (handler: RequestHandler): RequestHandler =>
  (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);
const actor = (req: Request) => (req as AuthRequest).auth!;
// Reviewers can decide payments, so they can also read the ones in their own organization.
const paymentReadPermissions = ["payments:read", "payments:verify"] as const;
export const paymentsRouter = Router();

paymentsRouter.get(
  "/",
  withTenant(paymentReadPermissions),
  asyncRoute(async (req, res) =>
    sendResponse(
      res,
      200,
      "Payments retrieved.",
      {
        payments: (await listAccountPayments(
        actor(req).organizationId,
        typeof req.query.status === "string" ? req.query.status : undefined,
        )).map(({ proofFileKey, ...payment }) => ({ ...payment, hasProof: Boolean(proofFileKey) })),
        canDecide: await canDecidePayments(actor(req)),
        ...(await layoutMeta(req, "payments")),
      },
    ),
  ),
);
paymentsRouter.get(
  "/counts",
  withTenant(paymentReadPermissions),
  asyncRoute(async (req, res) =>
    sendResponse(
      res,
      200,
      "Payment counts retrieved.",
      await accountPaymentCounts(actor(req).organizationId),
    ),
  ),
);
paymentsRouter.get(
  "/attempts",
  withTenant(paymentReadPermissions),
  asyncRoute(async (req, res) => {
    const parsed = attemptQuerySchema.safeParse(req.query);
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Check the filters and try again.");
    sendResponse(res, 200, "Payment attempts retrieved.", await listPaymentAttempts(actor(req).organizationId, parsed.data));
  }),
);

/** Which accounts receive the registration fee. Needs payments:write, which Accounts and the Organization Admin have. */
const ACCOUNTS_PERMISSION = "payments:write";
const parseAccount = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Check the account details and try again.");
  return parsed.data;
};
paymentsRouter.get(
  "/accounts",
  withTenant(ACCOUNTS_PERMISSION),
  asyncRoute(async (req, res) => sendResponse(res, 200, "Receiving accounts retrieved.", await listReceivingAccounts(actor(req)))),
);
paymentsRouter.post(
  "/accounts",
  withTenant(ACCOUNTS_PERMISSION),
  asyncRoute(async (req, res) => sendResponse(res, 201, "Account added.", await addReceivingAccount(actor(req), parseAccount(newAccountSchema, req.body)))),
);
paymentsRouter.put(
  "/accounts/order",
  withTenant(ACCOUNTS_PERMISSION),
  asyncRoute(async (req, res) => sendResponse(res, 200, "Order saved.", await orderReceivingAccounts(actor(req), parseAccount(accountOrderSchema, req.body).accountIds))),
);
paymentsRouter.patch(
  "/accounts/:accountId",
  withTenant(ACCOUNTS_PERMISSION),
  asyncRoute(async (req, res) => sendResponse(res, 200, "Account saved.", await changeReceivingAccount(actor(req), String(req.params.accountId), parseAccount(accountChangeSchema, req.body)))),
);
paymentsRouter.put(
  "/accounts/:accountId/qr",
  withTenant(ACCOUNTS_PERMISSION),
  asyncRoute(async (req, res) => {
    const { file, mimeType } = await parseSingleFile(req, { maxBytes: MAX_QR_BYTES, paymentProof: true });
    if (mimeType === "application/pdf") throw new ApiError(415, "INVALID_FILE_TYPE", "Upload the QR code as a JPG or PNG picture.");
    sendResponse(res, 200, "QR code saved.", await saveAccountQr(actor(req), String(req.params.accountId), file));
  }),
);
paymentsRouter.get(
  "/accounts/:accountId/qr",
  withTenant(ACCOUNTS_PERMISSION),
  asyncRoute(async (req, res) => sendStoredFile(res, await findAccountQr(actor(req).organizationId, String(req.params.accountId)))),
);
paymentsRouter.get(
  "/:paymentId/proof",
  withTenant(paymentReadPermissions),
  asyncRoute(async (req, res) => {
    const payment = await listAccountPayments(actor(req).organizationId);
    const row = payment.find(
      (item) => item.id === String(req.params.paymentId),
    );
    if (!row?.proofFileKey) return res.sendStatus(404);
    await sendStoredFile(res, row.proofFileKey);
  }),
);
paymentsRouter.get(
  "/:paymentId/online-details",
  withTenant(paymentReadPermissions),
  asyncRoute(async (req, res) => {
    const { organizationId, userId } = actor(req);
    sendResponse(res, 200, "Online payment details retrieved.", await getOnlinePaymentDetails(organizationId, userId, String(req.params.paymentId)));
  }),
);
paymentsRouter.patch(
  "/:paymentId/verify",
  withTenant(),
  asyncRoute(async (req, res) => {
    if (!(await canDecidePayments(actor(req)))) {
      const user = await tenantPrisma.user.findFirst({ where: { id: actor(req).userId, organizationId: actor(req).organizationId }, select: { role: true } });
      const message = user?.role === "CRM_ORGANIZATION_ADMIN"
        ? "Organization administrators can view payments but cannot approve or reject them."
        : "You need the payments:verify permission to approve or reject payments.";
      return res.status(403).json({ success: false, statusCode: 403, error: "FORBIDDEN", message });
    }
    const parsed = z
      .object({
        decision: z.enum(["VERIFIED", "REJECTED"]),
        utr: z.string().trim().max(100).optional(),
        amountPaid: z.coerce.number().finite().optional(),
        reason: z.string().trim().max(2000).optional(),
        remarks: z.string().trim().max(2000).optional(),
      })
      .strict()
      .parse(req.body);
    const result = await verifyPayment({
      organizationId: actor(req).organizationId,
      actorUserId: actor(req).userId,
      paymentId: String(req.params.paymentId),
      decision: parsed.decision,
      utr: parsed.utr,
      amountPaid: parsed.amountPaid,
      reason: parsed.reason ?? parsed.remarks,
    });
    sendResponse(res, 200, "Registration payment review saved.", result);
  }),
);

const canDecidePayments = async (auth: NonNullable<AuthRequest["auth"]>) => {
  const user = await tenantPrisma.user.findFirst({ where: { id: auth.userId, organizationId: auth.organizationId, status: "ACTIVE" }, select: { role: true } });
  return canUserDecidePayment(user?.role, await getUserEffectivePermissionScope(
    tenantPrisma as unknown as import("../../generated/prisma/client.js").PrismaClient,
    auth.organizationId,
    auth.userId,
    "payments:verify",
  ));
};

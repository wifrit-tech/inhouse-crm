import type { Router } from "express";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { asyncRoute } from "../admissions/route-support.js";
import { sendStoredFile } from "../student/stored-file.js";
import { consultancyUser, consultancyUserWithAny, STATEMENT_ACCESS } from "./access.js";
import { addLedger, changeLedger, ledgerChangeSchema, listLedgers, newLedgerSchema } from "./ledgers.js";
import { chequeStatusSchema, setChequeStatus } from "./cheques.js";
import { collectPayment, findPaymentFile, paymentForm } from "./payments.js";
import { paymentSchema } from "./payment-input.js";
import { sendStudentPhoto } from "./photo.js";
import { reversalSchema, reverseEntry } from "./reversal.js";
import { getStatement } from "./statement.js";
import { readPaymentForm } from "./upload.js";

/** The Cons Fee screen, the Statement and Manage Ledgers, all opened from Fees Receivable. */
const PAGE = "consultancy:receivables";
/** Statements, their files and the photo are also opened from Cancelled Students. */
const STATEMENT_PAGES = [PAGE, "consultancy:cancelled"];
const badLedger = () => new ApiError(400, "VALIDATION_ERROR", "Enter a ledger name. Name, bank account and company can have up to 120 characters each.");

export const addPaymentRoutes = (router: Router) => {
  router.get(
    "/ledgers",
    withTenant(PAGE),
    asyncRoute(async (req, res) => {
      const user = await consultancyUser(req, "consultancy:manage-ledgers");
      sendResponse(res, 200, "Ledgers retrieved.", await listLedgers(user));
    }),
  );

  router.post(
    "/ledgers",
    withTenant(PAGE),
    asyncRoute(async (req, res) => {
      const user = await consultancyUser(req, "consultancy:manage-ledgers");
      const parsed = newLedgerSchema.safeParse(req.body);
      if (!parsed.success) throw badLedger();
      sendResponse(res, 201, "Ledger added.", await addLedger(user, parsed.data));
    }),
  );

  router.patch(
    "/ledgers/:ledgerId",
    withTenant(PAGE),
    asyncRoute(async (req, res) => {
      const user = await consultancyUser(req, "consultancy:manage-ledgers");
      const parsed = ledgerChangeSchema.safeParse(req.body);
      if (!parsed.success) throw badLedger();
      sendResponse(res, 200, "Ledger saved.", await changeLedger(user, String(req.params.ledgerId), parsed.data));
    }),
  );

  router.get(
    "/students/:studentId/payment-form",
    withTenant(PAGE),
    asyncRoute(async (req, res) => {
      const user = await consultancyUser(req, "consultancy:collect");
      sendResponse(res, 200, "Fee details retrieved.", await paymentForm(user, String(req.params.studentId)));
    }),
  );

  router.get(
    "/students/:studentId/photo",
    withTenant(STATEMENT_PAGES),
    asyncRoute(async (req, res) => {
      const user = await consultancyUserWithAny(req, [PAGE, "consultancy:collect"], ...STATEMENT_ACCESS);
      await sendStudentPhoto(res, user, String(req.params.studentId));
    }),
  );

  router.post(
    "/students/:studentId/payments",
    withTenant(PAGE),
    asyncRoute(async (req, res) => {
      const user = await consultancyUser(req, "consultancy:collect");
      const { fields, files } = await readPaymentForm(req, res);
      const parsed = paymentSchema.safeParse(fields);
      if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", parsed.error.issues.find(({ path }) => path.length)?.message ?? "Check the form and try again.");
      if (parsed.data.restAsConcession) await consultancyUser(req, "consultancy:concession");
      sendResponse(res, 201, "Payment saved.", await collectPayment(user, String(req.params.studentId), parsed.data, files));
    }),
  );

  router.get(
    "/students/:studentId/statement",
    withTenant(STATEMENT_PAGES),
    asyncRoute(async (req, res) => {
      const user = await consultancyUserWithAny(req, ...STATEMENT_ACCESS);
      sendResponse(res, 200, "Statement retrieved.", await getStatement(user, String(req.params.studentId)));
    }),
  );

  router.post(
    "/students/:studentId/entries/:entryId/reversal",
    withTenant(PAGE),
    asyncRoute(async (req, res) => {
      const user = await consultancyUser(req, "consultancy:statement", "consultancy:reverse");
      const parsed = reversalSchema.safeParse(req.body);
      if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Write a reason of up to 500 characters.");
      sendResponse(res, 201, "Entry reversed.", await reverseEntry(user, String(req.params.studentId), String(req.params.entryId), parsed.data));
    }),
  );

  router.patch(
    "/students/:studentId/payments/:entryId/cheque",
    withTenant(PAGE),
    asyncRoute(async (req, res) => {
      const user = await consultancyUser(req, "consultancy:collect");
      const parsed = chequeStatusSchema.safeParse(req.body);
      if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Choose Cleared or Bounced.");
      sendResponse(res, 200, "Cheque saved.", await setChequeStatus(user, String(req.params.studentId), String(req.params.entryId), parsed.data.status));
    }),
  );

  router.get(
    "/students/:studentId/payments/:entryId/files/:index",
    withTenant(STATEMENT_PAGES),
    asyncRoute(async (req, res) => {
      const user = await consultancyUserWithAny(req, ...STATEMENT_ACCESS);
      const index = /^[0-4]$/.test(String(req.params.index)) ? Number(req.params.index) : -1;
      await sendStoredFile(res, await findPaymentFile(user, String(req.params.studentId), String(req.params.entryId), index));
    }),
  );
};

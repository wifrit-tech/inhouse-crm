import { Router, type Request, type RequestHandler } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import type { AuthRequest } from "../../middleware/require-auth.js";
import { withTenant } from "../../middleware/with-tenant.js";
import { ApiError } from "../../lib/errors.js";
import { sendResponse } from "../../lib/response.js";
import { checkOwnPaymentLink } from "../payments/link-service.js";
import { checkPayment, getRegistrationPayment, reportFailure, retryPayment, startPayment } from "../payments/attempt-service.js";
import { findAttemptQr, submitAttemptProof } from "../payments/attempt-proof.js";
import { getOwnOnlineDetails } from "../payments/online-details.js";
import { addPaymentProof } from "./payment-proof.js";
import { findOwnConsultancyFile, findOwnRefundFile, getStudentPayments } from "./payments-page.js";
import * as service from "./service.js";
import { inRupees, REGISTRATION_FEE } from "../payments/registration-fee.js";
import {
  getParsedStudentDocument,
  MAX_PAYMENT_PROOF_BYTES,
  parseSingleFile,
  parseStudentDocumentUpload,
} from "./upload.js";
import { sendStudentDocumentPreview } from "./cloudinary-storage.js";
import { sendStoredFile } from "./stored-file.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { registrationLetterPdf } from "./registration-letter.js";
import { listStudentUpdates, markStudentUpdatesSeen, updatesSeenSchema } from "./updates.js";

export const studentRouter = Router();

const asyncRoute =
  (handler: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };

const actor = (req: Request) => {
  const auth = (req as AuthRequest).auth!;
  return { organizationId: auth.organizationId, userId: auth.userId };
};
const requireInternalWorkspace = (req: Request) => {
  if ((req as AuthRequest).workspaceType === "SAAS")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Student features are only available in Internal CRM.",
    );
};

const preferencesSchema = z.object({
  collegeIds: z.array(z.string().trim().min(1)).min(1).max(2),
});
const profileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(120),
    middleName: z.string().trim().max(120).optional().nullable(),
    lastName: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(1).max(40),
    gender: z.string().trim().min(1).max(40),
    dob: z.string().date(),
    fatherName: z.string().trim().min(1).max(160),
    fatherMobile: z.string().trim().max(40).optional().nullable(),
    motherName: z.string().trim().max(160).optional().nullable(),
    motherMobile: z.string().trim().max(40).optional().nullable(),
    address: z.string().trim().min(1).max(1000),
    district: z.string().trim().min(1).max(120),
    pinCode: z.string().trim().min(1).max(20),
    stateId: z.string().trim().min(1),
    hsPassYear: z
      .union([
        z.null(),
        z
          .string()
          .regex(/^\d{4}$/, "Enter a four-digit year")
          .transform(Number)
          .refine(
            (year) => year >= 1990 && year <= new Date().getFullYear(),
            "Year must be from 1990 through the current year",
          ),
      ])
      .optional(),
    hsMarks: z
      .union([
        z.null(),
        z
          .string()
          .regex(
            /^(?:100(?:\.0{1,2})?|(?:0|[1-9]\d?)(?:\.\d{1,2})?)$/,
            "Enter a percentage from 0 to 100 with up to 2 decimal places",
          )
          .transform(Number),
      ])
      .optional(),
    neetScore: z
      .union([
        z.null(),
        z
          .string()
          .regex(/^\d{1,3}$/, "Enter a whole number from 0 to 720")
          .transform(Number)
          .refine((score) => score <= 720, "NEET score must be from 0 to 720"),
      ])
      .optional(),
    declarationAccepted: z.literal(true),
    collegeIds: z.array(z.string().trim().min(1)).min(1).max(2),
    countryIds: z.array(z.string().trim().min(1)).min(1).max(2),
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.collegeIds).size !== value.collegeIds.length)
      context.addIssue({
        code: "custom",
        path: ["collegeIds", 1],
        message: "First and second college choices must differ.",
      });
  });

studentRouter.get(
  "/me",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    const portal = await service.getStudentPortal(organizationId, userId);
    const data =
      (req as AuthRequest).workspaceType === "INTERNAL"
        ? { ...portal, workspaceType: "INTERNAL" as const }
        : portal;
    sendResponse(
      res,
      200,
      data.isStudent
        ? "Student portal loaded successfully."
        : "This page is for students. Sign in with a student account.",
      data,
    );
  }),
);

studentRouter.get(
  "/me/updates",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    sendResponse(res, 200, "Updates retrieved.", await listStudentUpdates(organizationId, userId));
  }),
);

studentRouter.post(
  "/me/updates/seen",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const parsed = updatesSeenSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "The updates could not be marked as seen. Refresh the page and try again.");
    const { organizationId, userId } = actor(req);
    sendResponse(res, 200, "Updates marked as seen.", await markStudentUpdatesSeen(organizationId, userId, new Date(parsed.data.through)));
  }),
);

studentRouter.get(
  "/me/registration-letter",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    const student = await tenantPrisma.student.findFirst({
      where: { organizationId, userId },
      select: {
        fullName: true,
        registrationId: true,
        createdAt: true,
        email: true,
        branch: { select: { branchName: true } },
        applications: {
          where: { preference: 1 },
          select: { college: { select: { name: true, country: true } } },
        },
        user: { select: { email: true } },
      },
    });
    if (!student)
      throw new ApiError(404, "NOT_FOUND", "Student profile was not found.");
    const college = student.applications[0]?.college;
    const pdf = registrationLetterPdf([
      `Student: ${student.fullName}`,
      `Registration ID: ${student.registrationId}`,
      `Login email: ${student.email ?? student.user?.email ?? "—"}`,
      `Branch: ${student.branch.branchName}`,
      `First choice: ${college ? `${college.name}, ${college.country}` : "—"}`,
      `Registered: ${student.createdAt.toISOString().slice(0, 10)}`,
    ]);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="registration-${student.registrationId.replace(/[^a-zA-Z0-9-]/g, "")}.pdf"`,
    );
    res.send(pdf);
  }),
);

studentRouter.get(
  "/me/admissions/:applicationId/:kind/file",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    const kind = String(req.params.kind);
    if (kind !== "invitation" && kind !== "visa" && kind !== "letter")
      throw new ApiError(404, "NOT_FOUND", "File not found.");
    const student = await tenantPrisma.student.findFirst({
      where: service.studentFlightFileWhere(organizationId, userId),
      select: { id: true },
    });
    const app =
      student &&
      (await tenantPrisma.collegeApplication.findFirst({
        where: service.studentAdmissionFileWhere(
          organizationId,
          student.id,
          String(req.params.applicationId),
        ),
        select: {
          invitationFileKey: true,
          visaFileKey: true,
          letterFileKey: true,
        },
      }));
    const key =
      kind === "invitation"
        ? app?.invitationFileKey
        : kind === "visa"
          ? app?.visaFileKey
          : app?.letterFileKey;
    if (!key) throw new ApiError(404, "NOT_FOUND", "File not found.");
    await sendStoredFile(res, key, req.query.download === "1");
  }),
);

studentRouter.get(
  "/me/flight-ticket/file",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    const student = await tenantPrisma.student.findFirst({
      where: service.studentFlightFileWhere(organizationId, userId),
      select: { ticketFileKey: true },
    });
    if (!student?.ticketFileKey)
      throw new ApiError(404, "NOT_FOUND", "File not found.");
    await sendStoredFile(res, student.ticketFileKey, req.query.download === "1");
  }),
);

studentRouter.put(
  "/me/preferences",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const parsed = preferencesSchema.safeParse(req.body);
    if (
      parsed.success &&
      parsed.data.collegeIds.length !== 2 &&
      (req as AuthRequest).workspaceType !== "INTERNAL"
    ) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose two different colleges for your preferences.",
      );
    }
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Choose one or two different colleges for your preferences.",
      );
    const { organizationId, userId } = actor(req);
    const preferences = await service.savePreferences(
      organizationId,
      userId,
      parsed.data.collegeIds,
    );
    sendResponse(
      res,
      200,
      "College preferences saved successfully.",
      preferences,
    );
  }),
);

studentRouter.put(
  "/me/profile",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Complete the required profile fields and declaration.",
        parsed.error.issues.map((issue) => ({
          field: issue.path.map(String).join("."),
          message: issue.message,
        })),
      );
    const { organizationId, userId } = actor(req);
    const data = await service.saveStudentProfile(
      organizationId,
      userId,
      parsed.data,
    );
    sendResponse(res, 200, "Student profile saved successfully.", data);
  }),
);

studentRouter.post(
  "/me/documents",
  withTenant(),
  parseStudentDocumentUpload,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const upload = getParsedStudentDocument(req);
    const { organizationId, userId } = actor(req);
    const document = await service.addStudentDocument(
      organizationId,
      userId,
      upload,
    );
    sendResponse(res, 201, "Document uploaded successfully.", document);
  }),
);

studentRouter.post(
  "/me/payments/proof",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const upload = await parseSingleFile(req, {
      maxBytes: 2 * 1024 * 1024,
      paymentProof: true,
    });
    const { organizationId, userId } = actor(req);
    const payment = await addPaymentProof(
      { organizationId, userId },
      upload,
    );
    sendResponse(res, 201, "Payment proof uploaded successfully.", payment);
  }),
);

/** The Payments page. It is read again every 15 seconds, so it never asks Razorpay. */
studentRouter.get(
  "/me/payments",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    sendResponse(res, 200, "Payments retrieved.", await getStudentPayments(actor(req)));
  }),
);

studentRouter.get(
  "/me/payments/consultancy/:entryId/files/:index",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const index = /^[0-4]$/.test(String(req.params.index)) ? Number(req.params.index) : -1;
    await sendStoredFile(res, await findOwnConsultancyFile(actor(req), String(req.params.entryId), index), req.query.download === "1");
  }),
);

studentRouter.get(
  "/me/payments/refunds/:refundId/proof",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    await sendStoredFile(res, await findOwnRefundFile(actor(req), String(req.params.refundId)), req.query.download === "1");
  }),
);

const limitPerStudent = (limit: number, message: string) => rateLimit({
  windowMs: 60_000,
  limit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "TOO_MANY_REQUESTS", message },
  keyGenerator: (req) => {
    const auth = (req as AuthRequest).auth;
    return auth ? `${auth.organizationId}:${auth.userId}` : ipKeyGenerator(req.ip ?? "unknown");
  },
});
const paymentCheckLimiter = limitPerStudent(12, "Your payment was checked several times. Wait a minute and try again.");
/** Counted apart, so opening details never uses up the checks of a payment. */
const onlineDetailsLimiter = limitPerStudent(30, "Payment details were opened many times. Wait a minute and try again.");

/** Asks Razorpay, so it is read only when the student opens the details, never on a timer. */
studentRouter.get(
  "/me/payments/:paymentId/online-details",
  withTenant(),
  onlineDetailsLimiter,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    sendResponse(res, 200, "Online payment details retrieved.", await getOwnOnlineDetails(actor(req), String(req.params.paymentId)));
  }),
);

/** Reads nothing from the request: Razorpay's own record decides the result. */
studentRouter.post(
  "/me/payment-link/check",
  withTenant(),
  paymentCheckLimiter,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    sendResponse(res, 200, "Payment status checked.", await checkOwnPaymentLink(organizationId, userId));
  }),
);

/** The registration fee, in one or more parts. The student only names the amount; the server chooses the account. */
studentRouter.get(
  "/me/registration-payment",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    sendResponse(res, 200, "Registration fee retrieved.", await getRegistrationPayment(actor(req)));
  }),
);

studentRouter.post(
  "/me/registration-payment",
  withTenant(),
  paymentCheckLimiter,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const parsed = z.object({ amount: z.number().min(1).max(REGISTRATION_FEE).multipleOf(0.01) }).strict().safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", `Enter an amount from ₹1 to ${inRupees(REGISTRATION_FEE)}, with at most two decimals.`);
    sendResponse(res, 201, "Payment started.", await startPayment(actor(req), parsed.data.amount));
  }),
);

studentRouter.post(
  "/me/registration-payment/:attemptId/retry",
  withTenant(),
  paymentCheckLimiter,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const parsed = z.object({ option: z.enum(["SAME", "OTHER"]) }).strict().safeParse(req.body);
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Choose the same account or another account.");
    sendResponse(res, 201, "Payment started again.", await retryPayment(actor(req), String(req.params.attemptId), parsed.data.option));
  }),
);

studentRouter.post(
  "/me/registration-payment/:attemptId/fail",
  withTenant(),
  paymentCheckLimiter,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const parsed = z.object({ reason: z.string().trim().max(300).default("") }).strict().safeParse(req.body ?? {});
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Describe what went wrong in up to 300 characters.");
    sendResponse(res, 200, "Payment updated.", await reportFailure(actor(req), String(req.params.attemptId), parsed.data.reason));
  }),
);

/** The result always comes from Razorpay's own record, never from the browser. */
studentRouter.post(
  "/me/registration-payment/:attemptId/check",
  withTenant(),
  paymentCheckLimiter,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    sendResponse(res, 200, "Payment status checked.", await checkPayment(actor(req), String(req.params.attemptId)));
  }),
);

studentRouter.post(
  "/me/registration-payment/:attemptId/proof",
  withTenant(),
  paymentCheckLimiter,
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const upload = await parseSingleFile(req, { maxBytes: MAX_PAYMENT_PROOF_BYTES, paymentProof: true });
    sendResponse(res, 201, "Payment details sent to Accounts.", await submitAttemptProof(actor(req), String(req.params.attemptId), upload));
  }),
);

studentRouter.get(
  "/me/registration-payment/:attemptId/qr",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    await sendStoredFile(res, await findAttemptQr(actor(req), String(req.params.attemptId)));
  }),
);

studentRouter.get(
  "/me/documents/:id/file",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    const file = await service.getStudentFile(
      organizationId,
      userId,
      "document",
      String(req.params.id),
    );
    if (!("storageProvider" in file))
      throw new ApiError(404, "NOT_FOUND", "File not found.");
    await sendStudentDocumentPreview(res, file, req.query.download === "1");
  }),
);

studentRouter.get(
  "/me/payments/:id/proof",
  withTenant(),
  asyncRoute(async (req, res) => {
    requireInternalWorkspace(req);
    const { organizationId, userId } = actor(req);
    const file = await service.getStudentFile(
      organizationId,
      userId,
      "payment",
      String(req.params.id),
    );
    if (!("proofFileKey" in file))
      throw new ApiError(404, "NOT_FOUND", "File not found.");
    await sendStoredFile(res, file.proofFileKey, req.query.download === "1");
  }),
);

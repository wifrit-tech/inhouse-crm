import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { hasOpenPaymentLink, lockStudentPayments } from "../payments/link-service.js";
import { hasSubmittedPaymentProof } from "../payments/service.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { findConsultancyStudent, type ConsultancyUser } from "./access.js";
import { amount, indiaToday, readFeeTotals, rupees } from "./fees.js";
import { activeLedgers } from "./ledgers.js";
import { findStudentPhoto } from "./photo.js";
import { readStudentDetails } from "./student-list.js";
import { MAX_FILE_BYTES } from "./upload.js";
import { cleanUtr, isUtrInConsultancy, isUtrInRegistration, lockUtr } from "./utr.js";

type Tx = Prisma.TransactionClient;
export const FEE_NAME = "Consultancy Fee";

const stale = "The form could not be read. Refresh the page and try again.";
/** The fields of the Cons Fee form. They arrive as text beside the files, and the messages are shown to the user. */
export const paymentSchema = z
  .object({
    paidOn: z.string("Choose the payment date.").date("Choose the payment date.").refine((day) => day <= indiaToday(), "The payment date cannot be in the future."),
    amount: z.string("Enter the pay amount.").trim()
      .refine((value) => amount.safeParse(value).success && Number(value) > 0, "Enter a pay amount above zero, with at most 8 digits and 2 decimals."),
    /** Gives whatever is still due after this payment as a concession. */
    restAsConcession: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
    ledgerId: z.string("Choose a ledger.").min(1, "Choose a ledger.").max(64),
    mode: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CARD"], "Choose the payment mode."),
    utr: z.string().max(100, "The UTR can have up to 100 characters.").default("").transform(cleanUtr),
    narration: z.string().trim().max(500, "The narration can have up to 500 characters.").default(""),
    /** The dues the form showed. If they changed meanwhile, the user must look again. */
    currentDues: z.string(stale).refine((value) => amount.safeParse(value).success, stale),
    /** Created once per opened form, so a double click is saved only once. */
    requestId: z.string(stale).uuid(stale),
  })
  .strict()
  .refine(({ mode, utr }) => mode === "CASH" || utr, { message: "Enter the UTR number. Only cash payments can be saved without it.", path: ["utr"] });
export type PaymentInput = z.infer<typeof paymentSchema>;

export const receiptNo = (receiptNumber: number) => `CF-${String(receiptNumber).padStart(6, "0")}`;

/**
 * The student's fee, and why no payment can be added now, or null. Money must not arrive in two places at once.
 * An approval does not wait for our lock, so look for waiting registration payments before reading the totals.
 * One that is approved in between is then either still waiting here or already part of the totals.
 */
const readPaymentState = async (tx: Tx, organizationId: string, student: { id: string; cancelledAt: Date | null }) => {
  const linkOpen = await hasOpenPaymentLink(tx, organizationId, student.id);
  const waiting = await tx.payment.findMany({
    where: { organizationId, studentId: student.id, stage: "REGISTRATION", status: "PENDING" },
    select: { amount: true, proofFileKey: true },
  });
  const fee = await readFeeTotals(tx, organizationId, student.id);
  const blocked = student.cancelledAt ? { code: "REGISTRATION_CANCELLED", message: "This registration is cancelled, so payments cannot be added." }
    : !fee.dues ? { code: "FEE_NOT_ADDED", message: "Add this student's total fee on the Student Consultancy List first." }
    : linkOpen ? { code: "PAYMENT_LINK_ACTIVE", message: "This student has an open online link for the registration fee. Wait until it is paid, or ask the counsellor to cancel it." }
    : waiting.some(hasSubmittedPaymentProof) ? { code: "PAYMENT_PROOF_UNDER_REVIEW", message: "This student's registration payment is waiting for review. Accounts must approve or reject it first, because it changes the dues." }
    : !fee.dues.greaterThan(0) ? { code: "NOTHING_DUE", message: "Nothing is due. This student's fee is settled." }
    : null;
  return { fee, blocked };
};

/** Everything the Cons Fee screen shows. */
export const paymentForm = (user: ConsultancyUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const student = await findConsultancyStudent(tx, user, studentId);
    return {
      student: { ...(await readStudentDetails(tx, organizationId, studentId)), hasPhoto: Boolean(await findStudentPhoto(tx, organizationId, studentId)) },
      feeName: FEE_NAME,
      ...(await readPaymentState(tx, organizationId, student)),
      ledgers: await activeLedgers(tx, organizationId),
      today: indiaToday(),
    };
  });

/** The payment this form already saved, if any. */
const findSaved = async (tx: Tx, organizationId: string, studentId: string, requestId: string) => {
  const entry = await tx.consultancyEntry.findFirst({
    where: { organizationId, requestId, type: "PAYMENT" },
    select: { id: true, studentId: true, receiptNumber: true, amount: true, fileKeys: true },
  });
  if (!entry) return null;
  if (entry.studentId !== studentId) throw new ApiError(409, "REQUEST_ALREADY_USED", "This form was already used. Close it, open it again and save.");
  const concession = await tx.consultancyEntry.findFirst({ where: { organizationId, requestId, type: "CONCESSION" }, select: { amount: true } });
  return {
    entryId: entry.id,
    receiptNo: receiptNo(entry.receiptNumber!),
    amount: entry.amount,
    concession: concession?.amount ?? null,
    fileCount: entry.fileKeys.length,
    dues: (await readFeeTotals(tx, organizationId, studentId)).dues,
  };
};

/** Refuses the payment, or returns the concession that belongs to it. Runs before the upload and again under the locks. */
const checkPayment = async (tx: Tx, user: ConsultancyUser, studentId: string, input: PaymentInput) => {
  const { organizationId } = user;
  const student = await findConsultancyStudent(tx, user, studentId);
  const { fee, blocked } = await readPaymentState(tx, organizationId, student);
  if (blocked) throw new ApiError(409, blocked.code, blocked.message);

  const dues = fee.dues!, paid = new Prisma.Decimal(input.amount);
  if (!dues.equals(input.currentDues))
    throw new ApiError(409, "DUES_CHANGED", `The dues changed while this form was open. ${rupees(dues)} is due now. Check the amount and save again.`);
  if (paid.greaterThan(dues))
    throw new ApiError(409, "AMOUNT_ABOVE_DUES", `The pay amount cannot be more than the dues of ${rupees(dues)}.`);

  // Holding the row stops the ledger from being deactivated until this payment is saved.
  const ledger = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "ConsultancyLedger" WHERE "id" = ${input.ledgerId} AND "organizationId" = ${organizationId} AND "isActive" FOR SHARE`;
  if (!ledger.length) throw new ApiError(409, "LEDGER_NOT_ACTIVE", "This ledger is not active. Choose another one.");

  if (input.utr) {
    if (await isUtrInConsultancy(tx, organizationId, input.utr))
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR is already used for another consultancy payment. Check the number.");
    if (await isUtrInRegistration(tx, organizationId, input.utr))
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR is already used for a registration payment. Check the number.");
  }
  return input.restAsConcession ? dues.minus(paid) : new Prisma.Decimal(0);
};

/** The number is taken in the payment's own transaction, so a refused payment leaves no gap. */
const nextReceiptNumber = async (tx: Tx, organizationId: string) => {
  const [row] = await tx.$queryRaw<Array<{ number: number }>>`
    INSERT INTO "ConsultancyReceiptCounter" ("organizationId", "nextReceiptNumber") VALUES (${organizationId}, 2)
    ON CONFLICT ("organizationId") DO UPDATE SET "nextReceiptNumber" = "ConsultancyReceiptCounter"."nextReceiptNumber" + 1, "updatedAt" = now()
    RETURNING "nextReceiptNumber" - 1 AS "number"`;
  return row!.number;
};

const savePayment = (user: ConsultancyUser, studentId: string, input: PaymentInput, fileKeys: string[]) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    await lockStudentPayments(tx, organizationId, studentId);
    const saved = await findSaved(tx, organizationId, studentId, input.requestId);
    if (saved) return { saved, isNew: false };
    if (input.utr) await lockUtr(tx, organizationId, input.utr);
    const concession = await checkPayment(tx, user, studentId, input);

    const receiptNumber = await nextReceiptNumber(tx, organizationId);
    const entry = {
      organizationId,
      studentId,
      entryDate: new Date(input.paidOn),
      requestId: input.requestId,
      createdById: userId,
    };
    const payment = await tx.consultancyEntry.create({
      data: {
        ...entry,
        type: "PAYMENT",
        particulars: FEE_NAME,
        amount: input.amount,
        narration: input.narration || null,
        receiptNumber,
        mode: input.mode,
        ledgerId: input.ledgerId,
        utr: input.utr || null,
        fileKeys,
      },
      select: { id: true },
    });
    const audit = { organizationId, actorUserId: userId, recordType: "Student", recordId: studentId };
    await tx.auditLog.create({
      data: { ...audit, action: "consultancy.payment_added", metadata: { entryId: payment.id, receiptNo: receiptNo(receiptNumber), amount: input.amount, mode: input.mode, ledgerId: input.ledgerId } },
    });
    if (concession.greaterThan(0)) {
      const { id } = await tx.consultancyEntry.create({
        data: { ...entry, type: "CONCESSION", particulars: "Concession", amount: concession, narration: `Rest amount concession with ${receiptNo(receiptNumber)}` },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: { ...audit, action: "consultancy.concession_given", metadata: { entryId: id, receiptNo: receiptNo(receiptNumber), amount: concession.toFixed(2) } },
      });
    }
    await tx.consultancyAccount.update({
      where: { studentId_organizationId: { studentId, organizationId } },
      data: { paidTotal: { increment: input.amount }, concessionTotal: { increment: concession } },
    });
    return { saved: (await findSaved(tx, organizationId, studentId, input.requestId))!, isNew: true };
  }).catch((error: unknown) => {
    // The lock and the check come first, so this is only the last line of defence.
    if ((error as { code?: string }).code === "P2002")
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR or form was already used. Refresh the page and check the student's dues.");
    throw error;
  });

/** Uploads run outside a transaction because they can be slow. Every attempt has its own files and removes them if it saves nothing. */
export const collectPayment = async (user: ConsultancyUser, studentId: string, input: PaymentInput, files: Buffer[]) => {
  const { organizationId } = user;
  // Refuse a bad request before uploading anything.
  const earlier = await tenantTransaction(organizationId, async (tx) => {
    await findConsultancyStudent(tx, user, studentId);
    const saved = await findSaved(tx, organizationId, studentId, input.requestId);
    if (!saved) await checkPayment(tx, user, studentId, input);
    return saved;
  });
  if (earlier) return earlier;

  const uploads = await Promise.allSettled(files.map((file) => storeStudentFile({ organizationId, studentId, file, maxBytes: MAX_FILE_BYTES })));
  const fileKeys = uploads.flatMap((upload) => (upload.status === "fulfilled" ? [upload.value.fileKey] : []));
  const removeFiles = () => Promise.all(fileKeys.map(removeStoredFile));
  try {
    const failed = uploads.find((upload) => upload.status === "rejected");
    if (failed) throw failed.reason;
    const { saved, isNew } = await savePayment(user, studentId, input, fileKeys);
    if (!isNew) await removeFiles();
    return saved;
  } catch (error) {
    await removeFiles();
    throw error;
  }
};

/** The stored location is for the server only and must never be sent to the browser. */
export const findPaymentFile = (user: ConsultancyUser, studentId: string, entryId: string, index: number) =>
  tenantTransaction(user.organizationId, async (tx) => {
    await findConsultancyStudent(tx, user, studentId);
    const entry = await tx.consultancyEntry.findFirst({
      where: { id: entryId, studentId, organizationId: user.organizationId, type: "PAYMENT" },
      select: { fileKeys: true },
    });
    const fileKey = entry?.fileKeys[index];
    if (!fileKey) throw new ApiError(404, "NOT_FOUND", "This file was not found.");
    return fileKey;
  });

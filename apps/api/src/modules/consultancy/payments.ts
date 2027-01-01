import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { hasOpenPaymentLink } from "../payments/link-service.js";
import { hasOpenAttempt, lockStudentPayments } from "../payments/registration-fee.js";
import { hasSubmittedPaymentProof } from "../payments/service.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { findConsultancyStudent, type ConsultancyUser } from "./access.js";
import { isChequeUsed } from "./cheques.js";
import { indiaToday, readFeeTotals, rupees } from "./fees.js";
import { hiddenBuiltInFields, readBuiltInFields } from "../custom-fields/built-in.js";
import { checkAnswers, listActiveFields, storeAnswers } from "../custom-fields/values.js";
import { findChosenOption, listFormOptions } from "../dropdowns/options.js";
import { activeLedgers } from "./ledgers.js";
import { notifyPaymentChange } from "./notices.js";
import { detailColumns, indiaNow, type PaymentInput } from "./payment-input.js";
import { findStudentPhoto } from "./photo.js";
import { readStudentDetails } from "./student-list.js";
import { MAX_FILE_BYTES } from "./upload.js";
import { isUtrInConsultancy, isUtrInRefund, isUtrInRegistration, lockUtr } from "./utr.js";

type Tx = Prisma.TransactionClient;
export const FEE_NAME = "Consultancy Fee";
const PROOF_NAMES = { UPI: "the screenshot of the UPI payment", BANK_TRANSFER: "the bank receipt", CARD: "the card slip", CHEQUE: "a photo of the cheque" } as const;

export const receiptNo = (receiptNumber: number) => `CF-${String(receiptNumber).padStart(6, "0")}`;

/**
 * The student's fee, and why no payment can be added now, or null. Money must not arrive in two places at once.
 * An approval does not wait for our lock, so look for waiting registration payments before reading the totals.
 * One that is approved in between is then either still waiting here or already part of the totals.
 */
const readPaymentState = async (tx: Tx, organizationId: string, student: { id: string; cancelledAt: Date | null }) => {
  const linkOpen = await hasOpenPaymentLink(tx, organizationId, student.id);
  const attemptOpen = await hasOpenAttempt(tx, organizationId, student.id);
  const waiting = await tx.payment.findMany({
    where: { organizationId, studentId: student.id, stage: "REGISTRATION", status: "PENDING" },
    select: { amount: true, proofFileKey: true },
  });
  const fee = await readFeeTotals(tx, organizationId, student.id);
  /** What may still be collected. Pending cheques are left out, so their money is not collected twice. */
  const collectable = fee.dues?.minus(fee.chequesPending) ?? null;
  const blocked = student.cancelledAt ? { code: "REGISTRATION_CANCELLED", message: "This registration is cancelled, so payments cannot be added." }
    : !fee.dues ? { code: "FEE_NOT_ADDED", message: "Add this student's total fee on the Student Consultancy List first." }
    : linkOpen ? { code: "PAYMENT_LINK_ACTIVE", message: "This student has an open online link for the registration fee. Wait until it is paid, or ask the counsellor to cancel it." }
    : attemptOpen ? { code: "PAYMENT_IN_PROGRESS", message: "This student is paying the registration fee online right now. Wait until that payment is finished, at most one hour." }
    : waiting.some(hasSubmittedPaymentProof) ? { code: "PAYMENT_PROOF_UNDER_REVIEW", message: "This student's registration payment is waiting for review. Accounts must approve or reject it first, because it changes the dues." }
    : !fee.dues.greaterThan(0) ? { code: "NOTHING_DUE", message: "Nothing is due. This student's fee is settled." }
    : !collectable!.greaterThan(0) ? { code: "CHEQUES_PENDING", message: "Pending cheques already cover the dues. Mark them cleared or bounced on the statement first." }
    : null;
  return { fee, collectable, blocked };
};

/** Everything the Cons Fee screen shows. */
export const paymentForm = (user: ConsultancyUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const student = await findConsultancyStudent(tx, user, studentId);
    const customFields = await listActiveFields(tx, organizationId, "CONSULTANCY_PAYMENT");
    return {
      student: { ...(await readStudentDetails(tx, organizationId, studentId)), hasPhoto: Boolean(await findStudentPhoto(tx, organizationId, studentId)) },
      feeName: FEE_NAME,
      ...(await readPaymentState(tx, organizationId, student)),
      ledgers: await activeLedgers(tx, organizationId),
      modes: (await listFormOptions(tx, organizationId, ["payment-mode"]))["payment-mode"],
      today: indiaToday(),
      now: indiaNow(),
      /** Most payments are entered by the person who took them. */
      receivedBy: (await tx.user.findFirst({ where: { id: user.userId, organizationId }, select: { name: true } }))?.name ?? "",
      ...(customFields.length ? { customFields } : {}),
      ...(await readBuiltInFields(tx, organizationId, "CONSULTANCY_PAYMENT")),
    };
  });

/** The payment this form already saved, if any. */
const findSaved = async (tx: Tx, organizationId: string, studentId: string, requestId: string) => {
  const entry = await tx.consultancyEntry.findFirst({
    where: { organizationId, requestId, type: "PAYMENT" },
    select: { id: true, studentId: true, receiptNumber: true, amount: true, fileKeys: true, chequeStatus: true },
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
    chequeStatus: entry.chequeStatus,
    dues: (await readFeeTotals(tx, organizationId, studentId)).dues,
  };
};

/** Refuses the payment, or returns the concession, the added payment mode and the extra fields that belong to it. Runs before the upload and again under the locks. */
const checkPayment = async (tx: Tx, user: ConsultancyUser, studentId: string, input: PaymentInput) => {
  const { organizationId } = user;
  const student = await findConsultancyStudent(tx, user, studentId);
  const { fee, collectable, blocked } = await readPaymentState(tx, organizationId, student);
  if (blocked) throw new ApiError(409, blocked.code, blocked.message);

  const dues = fee.dues!, open = collectable!, paid = new Prisma.Decimal(input.amount);
  if (!dues.equals(input.currentDues))
    throw new ApiError(409, "DUES_CHANGED", `The dues changed while this form was open. ${rupees(dues)} is due now. Check the amount and save again.`);
  if (paid.greaterThan(open))
    throw new ApiError(409, "AMOUNT_ABOVE_DUES", fee.chequesPending.greaterThan(0)
      ? `The pay amount cannot be more than ${rupees(open)}, because cheques of ${rupees(fee.chequesPending)} are still pending.`
      : `The pay amount cannot be more than the dues of ${rupees(dues)}.`);

  // Holding the row stops the ledger from being deactivated until this payment is saved.
  const ledger = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "ConsultancyLedger" WHERE "id" = ${input.ledgerId} AND "organizationId" = ${organizationId} AND "isActive" FOR SHARE`;
  if (!ledger.length) throw new ApiError(409, "LEDGER_NOT_ACTIVE", "This ledger is not active. Choose another one.");

  const modeOption = input.modeOption ? await findChosenOption(tx, organizationId, "payment-mode", { code: input.modeOption }, null) : null;
  if (input.modeOption && modeOption?.worksLike !== input.mode)
    throw new ApiError(409, "MODE_NOT_ACTIVE", "This payment mode can no longer be chosen. Choose another one.");

  if (input.mode === "CHEQUE" && (await isChequeUsed(tx, organizationId, studentId, input.chequeNumber, input.chequeBank)))
    throw new ApiError(409, "CHEQUE_ALREADY_USED", "This cheque is already saved. Check the cheque number and the bank.");
  if (input.mode === "CARD" && (await tx.consultancyEntry.findFirst({
    where: { organizationId, type: "PAYMENT", reversedAt: null, cardLast4: input.cardLast4, approvalNumber: { equals: input.approvalNumber, mode: "insensitive" } },
    select: { id: true },
  })))
    throw new ApiError(409, "APPROVAL_ALREADY_USED", "This card payment is already saved. Check the approval number and the last 4 digits.");
  if ("utr" in input) {
    if (await isUtrInConsultancy(tx, organizationId, input.utr))
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR is already used for another consultancy payment. Check the number.");
    if (await isUtrInRegistration(tx, organizationId, input.utr))
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR is already used for a registration payment. Check the number.");
    if (await isUtrInRefund(tx, organizationId, input.utr))
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR belongs to a refund that was paid to a student, not to a payment. Check the number.");
  }
  const customFields = await checkAnswers(tx, organizationId, "CONSULTANCY_PAYMENT", input.customFields ?? {});
  // A form that was open before the field was hidden still offers it. checkAnswers holds the lock that changes of the form wait for.
  if (input.restAsConcession && (await hiddenBuiltInFields(tx, organizationId, "CONSULTANCY_PAYMENT")).has("concession"))
    throw new ApiError(409, "CONCESSION_HIDDEN", "Concessions are switched off in Settings, under Custom Fields. Check the payment and save it again without one.");
  return { concession: input.restAsConcession ? open.minus(paid) : new Prisma.Decimal(0), modeOptionId: modeOption?.id ?? null, customFields };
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
    const earlier = await findSaved(tx, organizationId, studentId, input.requestId);
    if (earlier) return { saved: earlier, isNew: false };
    if ("utr" in input) await lockUtr(tx, organizationId, input.utr);
    const { concession, modeOptionId, customFields } = await checkPayment(tx, user, studentId, input);

    const receiptNumber = await nextReceiptNumber(tx, organizationId);
    const entry = {
      organizationId,
      studentId,
      requestId: input.requestId,
      createdById: userId,
    };
    const details = detailColumns(input), isCheque = input.mode === "CHEQUE";
    const payment = await tx.consultancyEntry.create({
      data: {
        ...entry,
        ...details,
        modeOptionId,
        type: "PAYMENT",
        particulars: FEE_NAME,
        amount: input.amount,
        receiptNumber,
        ledgerId: input.ledgerId,
        fileKeys,
      },
      select: { id: true },
    });
    const audit = { organizationId, actorUserId: userId, recordType: "Student", recordId: studentId };
    await tx.auditLog.create({
      data: { ...audit, action: "consultancy.payment_added", metadata: { entryId: payment.id, receiptNo: receiptNo(receiptNumber), amount: input.amount, mode: input.mode, ...(input.modeOption ? { modeOption: input.modeOption } : {}), ledgerId: input.ledgerId } },
    });
    await storeAnswers(tx, { organizationId, userId }, { form: "CONSULTANCY_PAYMENT", entryId: payment.id, studentId }, customFields);
    if (concession.greaterThan(0)) {
      const { id } = await tx.consultancyEntry.create({
        data: { ...entry, entryDate: details.entryDate, type: "CONCESSION", particulars: "Concession", amount: concession, narration: `Rest amount concession with ${receiptNo(receiptNumber)}` },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: { ...audit, action: "consultancy.concession_given", metadata: { entryId: id, receiptNo: receiptNo(receiptNumber), amount: concession.toFixed(2) } },
      });
    }
    // A cheque is money only after the bank has cleared it.
    if (!isCheque)
      await tx.consultancyAccount.update({
        where: { studentId_organizationId: { studentId, organizationId } },
        data: { paidTotal: { increment: input.amount }, concessionTotal: { increment: concession } },
      });
    const saved = (await findSaved(tx, organizationId, studentId, input.requestId))!;
    const received = isCheque
      ? `cheque ${input.chequeNumber} of ${rupees(saved.amount)} received (${saved.receiptNo}). It counts as paid after the bank clears it.`
      : `consultancy payment of ${rupees(saved.amount)} received (${saved.receiptNo}).${concession.greaterThan(0) ? ` Concession ${rupees(concession)}.` : ""} ${rupees(saved.dues!)} is due now.`;
    await notifyPaymentChange(tx, organizationId, studentId, isCheque ? "consultancy.cheque_received" : "consultancy.payment_added",
      { forStudent: `Your ${received}`, forStaff: received });
    return { saved, isNew: true };
  }).catch((error: unknown) => {
    // The lock and the check come first, so this is only the last line of defence.
    if ((error as { code?: string }).code === "P2002")
      throw new ApiError(409, "PAYMENT_ALREADY_SAVED", "This UTR, cheque, card payment or form was already used. Refresh the page and check the student's statement.");
    throw error;
  });

/** Uploads run outside a transaction because they can be slow. Every attempt has its own files and removes them if it saves nothing. */
export const collectPayment = async (user: ConsultancyUser, studentId: string, input: PaymentInput, files: Buffer[]) => {
  const { organizationId } = user;
  // Refuse a bad request before uploading anything.
  const earlier = await tenantTransaction(organizationId, async (tx) => {
    await findConsultancyStudent(tx, user, studentId);
    const saved = await findSaved(tx, organizationId, studentId, input.requestId);
    if (!saved) {
      try {
        await checkPayment(tx, user, studentId, input);
      } catch (error) {
        // On a double click the other request may have saved this form after we looked, which also changes the dues.
        const savedMeanwhile = error instanceof ApiError ? await findSaved(tx, organizationId, studentId, input.requestId) : null;
        if (savedMeanwhile) return savedMeanwhile;
        throw error;
      }
      if (input.mode !== "CASH" && !files.length)
        throw new ApiError(400, "FILE_REQUIRED", `Add ${PROOF_NAMES[input.mode]}. Only cash can be saved without a file.`);
    }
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
    // The Statement shows refunds too, and each has one proof.
    const refund = entry || index !== 0 ? null : await tx.studentRefund.findFirst({ where: { id: entryId, studentId, organizationId: user.organizationId }, select: { fileKey: true } });
    const fileKey = entry?.fileKeys[index] ?? refund?.fileKey;
    if (!fileKey) throw new ApiError(404, "NOT_FOUND", "This file was not found.");
    return fileKey;
  });

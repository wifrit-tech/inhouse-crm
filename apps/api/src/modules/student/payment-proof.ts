import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { lockUtr } from "../consultancy/utr.js";
import { assertUtrFree, requireProofReference } from "../payments/attempt-proof.js";
import { assertFits, requirePayingStudent, type StudentActor } from "../payments/attempt-service.js";
import { inRupees, lockStudentPayments, readRegistrationFee, REGISTRATION_FEE } from "../payments/registration-fee.js";
import { MIN_PAYMENT_AMOUNT, notifyRole } from "../payments/service.js";
import { Prisma } from "../../generated/prisma/client.js";
import { mapPayment, studentPaymentSelect } from "./service.js";
import { removeStoredFile, storeStudentFile } from "./stored-file.js";
import { MAX_PAYMENT_PROOF_BYTES, type ParsedUpload } from "./upload.js";

type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];
type Receipt = { amount: Prisma.Decimal; utr: string; paidOn: Date };
/** The same receipt sent again this soon is a double click, not a new receipt. */
const DOUBLE_CLICK_MS = 60_000;

const findJustSent = (tx: Tx, organizationId: string, studentId: string, { amount, utr }: Receipt) =>
  tx.payment.findFirst({
    where: { organizationId, studentId, stage: "REGISTRATION", status: "PENDING", utr, amount, createdAt: { gt: new Date(Date.now() - DOUBLE_CLICK_MS) } },
    select: studentPaymentSelect,
  });

/** Runs before the upload and again under the locks. */
const checkReceipt = async (tx: Tx, actor: StudentActor, { amount, utr }: Receipt) => {
  const student = await requirePayingStudent(tx, actor);
  if (student.cancelledAt) throw new ApiError(409, "REGISTRATION_CANCELLED", "Your registration is cancelled. Contact your counsellor.");
  if (!student.declarationAcceptedAt && !student.registrationCompletedAt)
    throw new ApiError(409, "FORM_NOT_SAVED", "Fill in and save your registration form first.");
  const { paid } = await readRegistrationFee(tx, actor.organizationId, student.id);
  if (paid.greaterThanOrEqualTo(REGISTRATION_FEE))
    throw new ApiError(409, "REGISTRATION_ALREADY_PAID", `Your full ${inRupees(REGISTRATION_FEE)} is verified, so no more receipts are needed. For any other payment, contact Accounts.`);
  await assertFits(tx, actor.organizationId, student.id, amount);
  await assertUtrFree(tx, actor.organizationId, utr);
};

/**
 * A receipt for the unpaid part of the registration fee, paid without the Payment section. Every receipt is its own
 * payment, so a rejected one stays in the history when the student sends another. It counts only after it is verified.
 */
export const addPaymentProof = async (actor: StudentActor, upload: ParsedUpload) => {
  const { organizationId } = actor;
  const value = String(upload.fields.amount ?? "").trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value) || Number(value) < MIN_PAYMENT_AMOUNT)
    throw new ApiError(400, "VALIDATION_ERROR", "Enter the amount on the receipt in rupees, with at most two decimals. It must be at least ₹0.01.");
  if (!upload.file.length) throw new ApiError(400, "FILE_REQUIRED", "Choose a file to upload.");
  const receipt: Receipt = { amount: new Prisma.Decimal(value), ...requireProofReference(upload.fields) };

  // Refuse a bad request before uploading. The upload itself runs outside a transaction because it can be slow.
  const { studentId, justSent } = await tenantTransaction(organizationId, async (tx) => {
    const { id } = await requirePayingStudent(tx, actor);
    const sent = await findJustSent(tx, organizationId, id, receipt);
    if (!sent) await checkReceipt(tx, actor, receipt);
    return { studentId: id, justSent: sent };
  });
  if (justSent) return mapPayment(justSent);

  const { fileKey } = await storeStudentFile({ organizationId, studentId, file: upload.file, maxBytes: MAX_PAYMENT_PROOF_BYTES });
  try {
    const { payment, isNew } = await saveReceipt(actor, studentId, receipt, upload, fileKey);
    if (!isNew) await removeStoredFile(fileKey);
    return mapPayment(payment);
  } catch (error) {
    await removeStoredFile(fileKey);
    throw error;
  }
};

const saveReceipt = (actor: StudentActor, studentId: string, receipt: Receipt, upload: ParsedUpload, fileKey: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId, userId } = actor;
    await lockStudentPayments(tx, organizationId, studentId);
    await lockUtr(tx, organizationId, receipt.utr);
    const justSent = await findJustSent(tx, organizationId, studentId, receipt);
    if (justSent) return { payment: justSent, isNew: false };
    await checkReceipt(tx, actor, receipt);
    const last = await tx.payment.findFirst({ where: { organizationId, studentId, stage: "REGISTRATION" }, orderBy: { attemptNo: "desc" }, select: { attemptNo: true } });
    const payment = await tx.payment.create({
      data: { organizationId, studentId, stage: "REGISTRATION", attemptNo: (last?.attemptNo ?? 0) + 1, status: "PENDING", proofFileKey: fileKey, ...receipt },
      select: studentPaymentSelect,
    });
    await tx.paymentProof.create({ data: { organizationId, paymentId: payment.id, storageKey: fileKey, fileName: upload.fileName, mimeType: upload.mimeType, sizeBytes: upload.file.length, uploadedById: userId } });
    await notifyRole(tx, organizationId, "ACCOUNTS", "payment.registration_proof_uploaded", {
      paymentId: payment.id,
      studentId,
      message: `A student uploaded a receipt for ${inRupees(receipt.amount)}. Open Payments to review it.`,
    });
    return { payment, isNew: true };
  });

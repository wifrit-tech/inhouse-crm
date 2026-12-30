import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { requireProofReference } from "../payments/attempt-proof.js";
import { lockStudentPayments } from "../payments/registration-fee.js";
import { MIN_PAYMENT_AMOUNT, notifyRole } from "../payments/service.js";
import { mapPayment, requireStudent, studentPaymentSelect } from "./service.js";
import { removeStoredFile, storeStudentFile } from "./stored-file.js";
import { MAX_PAYMENT_PROOF_BYTES, type ParsedUpload } from "./upload.js";

type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];
/** Registration receipts belong to a payment attempt, so its account and limit are known. See payments/attempt-proof.ts. */
const STAGE = "REMAINING" as const;

export const paymentProofResubmissionData = (input: {
  amount: number;
  paidOn: Date;
  utr: string | null;
  proofFileKey: string;
}) => ({
  ...input,
  status: "PENDING" as const,
  remarks: null,
  rejectionReason: null,
  amountPaid: null,
  verifiedById: null,
  verifiedAt: null,
});

const assertProofAllowed = async (tx: Tx, organizationId: string, studentId: string, utr: string) => {
  const used = await tx.payment.findFirst({
    where: {
      organizationId,
      utr: { equals: utr, mode: "insensitive" },
      // Students may resubmit their own proof for the same payment.
      OR: [{ status: "VERIFIED" }, { status: "PENDING", NOT: { studentId, stage: STAGE } }],
    },
    select: { id: true },
  });
  if (used)
    throw new ApiError(409, "UTR_ALREADY_USED", "This UTR has already been submitted. Check the number and try again.");
};

/** A receipt for the remaining fee. */
export const addPaymentProof = async (organizationId: string, userId: string, upload: ParsedUpload) => {
  if (upload.fields.stage !== STAGE)
    throw new ApiError(409, "USE_PAYMENT_SECTION", "Pay the registration fee in the Payment section. It shows the account to pay to and takes your UTR and receipt.");
  // Refuse a bad request before uploading. The upload itself runs outside a transaction because it can be slow.
  const proof = await tenantTransaction(organizationId, async (tx) => {
    const student = await requireStudent(tx, organizationId, userId);
    const amount = Number(upload.fields.amount);
    if (!Number.isFinite(amount) || amount < MIN_PAYMENT_AMOUNT)
      throw new ApiError(400, "VALIDATION_ERROR", "Enter the amount paid on the payment proof. It must be at least ₹0.01.");
    if (!upload.file.length)
      throw new ApiError(400, "FILE_REQUIRED", "Choose a file to upload.");
    const { utr, paidOn } = requireProofReference(upload.fields);
    await assertProofAllowed(tx, organizationId, student.id, utr);
    return { studentId: student.id, amount, utr, paidOn };
  });
  const { fileKey } = await storeStudentFile({
    organizationId,
    studentId: proof.studentId,
    file: upload.file,
    maxBytes: MAX_PAYMENT_PROOF_BYTES,
  });
  return savePaymentProof(organizationId, userId, upload, { ...proof, fileKey }).catch(async (error: unknown) => {
    await removeStoredFile(fileKey);
    throw error;
  });
};

const savePaymentProof = (
  organizationId: string,
  userId: string,
  upload: ParsedUpload,
  { studentId, amount, utr, paidOn, fileKey }: { studentId: string; amount: number; utr: string; paidOn: Date; fileKey: string },
) =>
  tenantTransaction(organizationId, async (tx) => {
    // Two uploads at once must not both create the first payment for this stage.
    await lockStudentPayments(tx, organizationId, studentId);
    await assertProofAllowed(tx, organizationId, studentId, utr);
    const existing = await tx.payment.findFirst({
      where: { organizationId, studentId, stage: STAGE },
      orderBy: { attemptNo: "desc" },
      select: { id: true, attemptNo: true, status: true },
    });
    const data = paymentProofResubmissionData({ amount, paidOn, utr, proofFileKey: fileKey });
    const payment =
      existing && existing.status !== "VERIFIED"
        ? await tx.payment.update({ where: { id: existing.id, organizationId }, data, select: studentPaymentSelect })
        : await tx.payment.create({
            data: { organizationId, studentId, stage: STAGE, attemptNo: (existing?.attemptNo ?? 0) + 1, ...data },
            select: studentPaymentSelect,
          });
    await tx.paymentProof.create({ data: { organizationId, paymentId: payment.id, storageKey: fileKey, fileName: upload.fileName, mimeType: upload.mimeType, sizeBytes: upload.file.length, uploadedById: userId } });
    await notifyRole(tx, organizationId, "ACCOUNTS", "payment.registration_proof_uploaded", {
      paymentId: payment.id,
      studentId,
      message: "A student uploaded a payment proof. Open Payments to review it.",
    });
    return mapPayment(payment);
  });

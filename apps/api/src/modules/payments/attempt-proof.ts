import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { cleanUtr, isUtrInConsultancy, lockUtr } from "../consultancy/utr.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { MAX_PAYMENT_PROOF_BYTES, type ParsedUpload } from "../student/upload.js";
import { acceptsProof, assertFits, getRegistrationPayment, isOpen, readOwnAttempt, requirePayingStudent, writeAttemptAudit, type StudentActor } from "./attempt-service.js";
import { lockAccounts } from "./receiving-accounts.js";
import { inRupees, limitDay, lockStudentPayments } from "./registration-fee.js";
import { notifyRole } from "./service.js";

type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];

/** The UTR and payment date typed beside a receipt. */
export const requireProofReference = (fields: ParsedUpload["fields"]) => {
  const utr = cleanUtr(fields.utr ?? "");
  if (!utr || utr.length > 100)
    throw new ApiError(400, "VALIDATION_ERROR", "Enter the UTR or transaction reference from your payment.");
  const paidOn = new Date(fields.paidOn ?? "");
  // One day of tolerance: the date is sent without a time zone.
  if (Number.isNaN(paidOn.getTime()) || paidOn.getTime() > Date.now() + 24 * 60 * 60 * 1000)
    throw new ApiError(400, "VALIDATION_ERROR", "Enter the date you paid. It cannot be in the future.");
  return { utr, paidOn };
};

/** Refuses a UTR that is on any other payment that counts or is being checked. Take lockUtr first when saving. */
export const assertUtrFree = async (tx: Tx, organizationId: string, utr: string) => {
  const [used] = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "Payment" WHERE "organizationId" = ${organizationId} AND "status" IN ('PENDING', 'VERIFIED')
      AND lower(regexp_replace("utr", '\\s', '', 'g')) = ${utr.toLowerCase()} LIMIT 1`;
  if (used || (await isUtrInConsultancy(tx, organizationId, utr)))
    throw new ApiError(409, "UTR_ALREADY_USED", "This UTR has already been submitted. Check the number and try again.");
};

/** Runs before the upload and again under the locks. */
const checkProof = async (tx: Tx, actor: StudentActor, attempt: Awaited<ReturnType<typeof readOwnAttempt>>, utr: string) => {
  if (!acceptsProof(attempt)) throw new ApiError(409, "PAYMENT_CHANGED", "Payment details cannot be added to this payment any more. Refresh the page.");
  if ((await requirePayingStudent(tx, actor)).cancelledAt) throw new ApiError(409, "REGISTRATION_CANCELLED", "Your registration is cancelled. Contact your counsellor.");
  // An open attempt already has its place in the limit. A closed one needs it back.
  if (!isOpen(attempt.status)) await assertFits(tx, actor.organizationId, attempt.studentId, attempt.amount);
  await assertUtrFree(tx, actor.organizationId, utr);
};

/**
 * The UTR and receipt of a payment to a bank or UPI account. It counts as pending until Accounts verifies it.
 * A closed attempt is accepted too, because the money may already have left the student's bank.
 */
export const submitAttemptProof = async (actor: StudentActor, attemptId: string, upload: ParsedUpload) => {
  const { organizationId, userId } = actor;
  const { utr, paidOn } = requireProofReference(upload.fields);
  if (!upload.file.length) throw new ApiError(400, "FILE_REQUIRED", "Choose a file to upload.");
  const { studentId } = await tenantTransaction(organizationId, async (tx) => {
    const attempt = await readOwnAttempt(actor, attemptId, tx);
    await checkProof(tx, actor, attempt, utr);
    return attempt;
  });
  const { fileKey } = await storeStudentFile({ organizationId, studentId, file: upload.file, maxBytes: MAX_PAYMENT_PROOF_BYTES });
  await tenantTransaction(organizationId, async (tx) => {
    await lockStudentPayments(tx, organizationId, studentId);
    await lockAccounts(tx, organizationId);
    await lockUtr(tx, organizationId, utr);
    const attempt = await readOwnAttempt(actor, attemptId, tx);
    await checkProof(tx, actor, attempt, utr);
    const last = await tx.payment.findFirst({ where: { organizationId, studentId, stage: "REGISTRATION" }, orderBy: { attemptNo: "desc" }, select: { attemptNo: true } });
    const payment = await tx.payment.create({
      data: { organizationId, studentId, stage: "REGISTRATION", amount: attempt.amount, paidOn, utr, proofFileKey: fileKey, attemptNo: (last?.attemptNo ?? 0) + 1, status: "PENDING" },
      select: { id: true },
    });
    await tx.paymentProof.create({ data: { organizationId, paymentId: payment.id, storageKey: fileKey, fileName: upload.fileName, mimeType: upload.mimeType, sizeBytes: upload.file.length, uploadedById: userId } });
    await tx.paymentAttempt.update({
      where: { id: attemptId, organizationId },
      data: { status: "SUBMITTED", reference: utr, paymentId: payment.id, failReason: null, countedOn: limitDay(), finishedAt: null },
      select: { id: true },
    });
    await writeAttemptAudit(tx, { organizationId, studentId, attemptId, actorUserId: userId, action: "submitted", details: { paymentId: payment.id } });
    await notifyRole(tx, organizationId, "ACCOUNTS", "payment.registration_proof_uploaded", {
      paymentId: payment.id, studentId, message: `A student sent a receipt for ${inRupees(attempt.amount)} paid to ${attempt.account.name}. Open Payments to review it.`,
    });
  }).catch(async (error: unknown) => {
    await removeStoredFile(fileKey);
    throw error;
  });
  return getRegistrationPayment(actor);
};

/** The QR code of the account this attempt was given, and only while it waits for the money. */
export const findAttemptQr = async (actor: StudentActor, attemptId: string) => {
  const { status, account } = await readOwnAttempt(actor, attemptId);
  if (status !== "STARTED" || !account.qrFileKey) throw new ApiError(404, "NOT_FOUND", "This payment has no QR code. Refresh the page.");
  return account.qrFileKey;
};

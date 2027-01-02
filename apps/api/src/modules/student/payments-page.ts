import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { readFeeTotals } from "../consultancy/fees.js";
import { receiptNo } from "../consultancy/payments.js";
import { readDecisions, toStudentRefunds } from "../consultancy/refunds.js";
import { optionNames } from "../dropdowns/options.js";
import { requirePayingStudent, type StudentActor } from "../payments/attempt-service.js";
import { inRupees, readRegistrationFee, REGISTRATION_FEE, toPublicFee } from "../payments/registration-fee.js";

type Tx = Parameters<Parameters<typeof tenantTransaction>[1]>[0];
/** IN_PROGRESS: started, not paid yet. CHECKING: money arrived online that Accounts must look at. */
type Status = "PENDING" | "VERIFIED" | "REJECTED" | "IN_PROGRESS" | "CHECKING" | "CHEQUE_PENDING" | "CHEQUE_BOUNCED" | "REVERSED";
interface StudentPaymentRow {
  id: string;
  kind: "REGISTRATION" | "CONSULTANCY";
  date: Date;
  amount: number;
  /** What the student entered, when Accounts verified another amount. */
  submittedAmount: number | null;
  mode: string;
  reference: string | null;
  receiptNo: string | null;
  status: Status;
  /** Why a receipt was rejected. Never a note between staff. */
  reason: string | null;
  /** This receipt is for a payment that is already in the list, so its amount is not counted again. */
  isRepeat: boolean;
  files: string[];
  /** Paid in Razorpay, so the details popup can also read the method and bank reference. */
  hasOnlineDetails: boolean;
}
const ONLINE = "Online (Razorpay)";
/** For a workspace without its own names. */
const MODES = { CASH: "Cash", UPI: "UPI", BANK_TRANSFER: "Bank Transfer", CHEQUE: "Cheque", CARD: "Card" } as const;

/** Receipts and online payments of the registration fee, with older receipts that were sent for the remaining fee. */
const registrationRows = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentPaymentRow[]> => {
  const payments = await tx.payment.findMany({
    where: { organizationId, studentId, amount: { gt: 0 }, NOT: { status: "PENDING", proofFileKey: "" } },
    select: {
      id: true, stage: true, amount: true, amountPaid: true, paidOn: true, createdAt: true, utr: true, proofFileKey: true, status: true, rejectionReason: true, remarks: true,
      paymentLink: { select: { id: true } }, paymentAttempt: { select: { razorpayOrderId: true, account: { select: { name: true } } } },
    },
  });
  return payments.map(({ amount, amountPaid, status, paymentAttempt, ...payment }) => {
    const counted = status === "VERIFIED" ? (amountPaid ?? amount) : amount;
    const isOnline = Boolean(payment.paymentLink || paymentAttempt?.razorpayOrderId);
    return {
      id: payment.id,
      kind: "REGISTRATION",
      date: payment.paidOn ?? payment.createdAt,
      amount: Number(counted),
      submittedAmount: counted.equals(amount) ? null : Number(amount),
      mode: isOnline ? ONLINE : (paymentAttempt?.account.name ?? "Receipt"),
      reference: payment.utr,
      receiptNo: null,
      status,
      reason: status === "REJECTED" ? (payment.rejectionReason ?? payment.remarks) : null,
      // Only closeRecordedReceipt verifies a receipt and leaves it out of the registration fee.
      isRepeat: status === "VERIFIED" && payment.stage === "REMAINING",
      files: payment.proofFileKey ? [`/api/student/me/payments/${payment.id}/proof`] : [],
      hasOnlineDetails: isOnline,
    };
  });
};

/** Online payments and transfers without a payment record yet. Open ones are part of the pending amount. */
const unfinishedRows = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentPaymentRow[]> => {
  const mine = { organizationId, studentId, paymentId: null };
  const [attempts, links] = [
    await tx.paymentAttempt.findMany({
      where: { ...mine, status: { in: ["STARTED", "PROCESSING", "REVIEW"] } },
      select: { id: true, amount: true, status: true, createdAt: true, reference: true, account: { select: { name: true, kind: true } } },
    }),
    await tx.paymentLink.findMany({
      where: { ...mine, stage: "REGISTRATION", status: { in: ["CREATING", "ACTIVE", "REVIEW"] } },
      select: { id: true, amount: true, status: true, createdAt: true, razorpayPaymentId: true },
    }),
  ];
  const row = (id: string, amount: number, date: Date, status: string, mode: string, reference: string | null): StudentPaymentRow => ({
    id, kind: "REGISTRATION", date, amount, submittedAmount: null, mode, reference, receiptNo: null, reason: null, isRepeat: false, files: [], hasOnlineDetails: false,
    status: status === "REVIEW" ? "CHECKING" : status === "PROCESSING" ? "PENDING" : "IN_PROGRESS",
  });
  return [
    ...attempts.map((a) => row(a.id, Number(a.amount), a.createdAt, a.status, a.account.kind === "RAZORPAY" ? ONLINE : a.account.name, a.reference)),
    ...links.map((l) => row(l.id, Number(l.amount), l.createdAt, l.status, ONLINE, l.razorpayPaymentId)),
  ];
};

/** Payments that Accounts recorded. Ledger, narration, sender and staff names are never selected. */
const consultancyRows = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentPaymentRow[]> => {
  const modeNames = await optionNames(tx, organizationId, "payment-mode");
  const entries = await tx.consultancyEntry.findMany({
    where: { organizationId, studentId, type: "PAYMENT" },
    select: {
      id: true, amount: true, paidAt: true, entryDate: true, mode: true, modeOption: { select: { label: true } }, utr: true, approvalNumber: true, chequeNumber: true, chequeStatus: true,
      receiptNumber: true, reversedAt: true, fileKeys: true,
    },
  });
  return entries.map(({ id, amount, mode, modeOption, chequeStatus, reversedAt, fileKeys, ...entry }) => ({
    id,
    kind: "CONSULTANCY",
    date: entry.paidAt ?? entry.entryDate,
    amount: Number(amount),
    submittedAmount: null,
    mode: modeOption?.label ?? (mode ? (modeNames.get(mode) ?? MODES[mode]) : "Payment"),
    // A reversed payment may have belonged to someone else, so its reference and files are not shown.
    reference: reversedAt ? null : (entry.utr ?? entry.approvalNumber ?? entry.chequeNumber),
    receiptNo: entry.receiptNumber === null ? null : receiptNo(entry.receiptNumber),
    status: reversedAt ? "REVERSED" : chequeStatus === "PENDING" ? "CHEQUE_PENDING" : chequeStatus === "BOUNCED" ? "CHEQUE_BOUNCED" : "VERIFIED",
    reason: null,
    isRepeat: false,
    files: reversedAt ? [] : fileKeys.map((_key, index) => `/api/student/me/payments/consultancy/${id}/files/${index}`),
    hasOnlineDetails: false,
  }));
};

/** Every payment of the student, newest first. */
export const readPaymentRows = async (tx: Tx, organizationId: string, studentId: string) =>
  [
    ...(await registrationRows(tx, organizationId, studentId)),
    ...(await unfinishedRows(tx, organizationId, studentId)),
    ...(await consultancyRows(tx, organizationId, studentId)),
  ].sort((a, b) => b.date.getTime() - a.date.getTime() || b.id.localeCompare(a.id));

/** Everything on the student's Payments page. The full fee uses the same totals as Fees Receivable. */
export const getStudentPayments = (actor: StudentActor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const student = await requirePayingStudent(tx, actor);
    const fee = await readRegistrationFee(tx, organizationId, student.id);
    const full = await readFeeTotals(tx, organizationId, student.id);
    const rows = await readPaymentRows(tx, organizationId, student.id);
    const blocked = !student.declarationAcceptedAt && !student.registrationCompletedAt
      ? "Fill in and save your registration form first."
      : fee.remaining.isZero()
        ? `Your payments of ${inRupees(fee.pending)} are still being checked, and they cover the rest of the fee.`
        : null;
    return {
      registration: toPublicFee(fee),
      fullFee: full.totalFee && full.dues && {
        total: Number(full.totalFee),
        registration: Number(full.registration),
        paid: Number(full.paid),
        concession: Number(full.concession),
        chequesPending: Number(full.chequesPending),
        remaining: Math.max(0, Number(full.dues)),
        excess: Math.max(0, -Number(full.dues)),
      },
      /** The Remaining Fee Receipt button. The upload itself checks the same rule. */
      receipt: { isShown: !student.cancelledAt && fee.paid.lessThan(REGISTRATION_FEE), blocked },
      payments: rows,
      /** What happens to money above the registration fee. */
      refunds: toStudentRefunds(fee.unsettled, await readDecisions(tx, organizationId, student.id)),
    };
  });

/** The proof of a refund, once Accounts has recorded it. */
export const findOwnRefundFile = (actor: StudentActor, refundId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const { id: studentId } = await requirePayingStudent(tx, actor);
    const refund = await tx.studentRefund.findFirst({ where: { id: refundId, organizationId, studentId }, select: { fileKey: true } });
    if (!refund?.fileKey) throw new ApiError(404, "NOT_FOUND", "This file was not found. Refresh the page.");
    return refund.fileKey;
  });

/** The stored location is for the server only. Another student's payment is reported as missing. */
export const findOwnConsultancyFile = (actor: StudentActor, entryId: string, index: number) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const { id: studentId } = await requirePayingStudent(tx, actor);
    const entry = await tx.consultancyEntry.findFirst({ where: { id: entryId, organizationId, studentId, type: "PAYMENT", reversedAt: null }, select: { fileKeys: true } });
    const fileKey = entry?.fileKeys[index];
    if (!fileKey) throw new ApiError(404, "NOT_FOUND", "This file was not found. Refresh the page.");
    return fileKey;
  });

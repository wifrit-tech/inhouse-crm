import { istDay } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { readPaymentAnswers, type FieldAnswer } from "../custom-fields/values.js";
import { optionNames } from "../dropdowns/options.js";
import { findConsultancyStudent, type ConsultancyUser } from "./access.js";
import { countsAsPaid } from "./cheques.js";
import { readFeeTotals } from "./fees.js";
import { receiptNo } from "./payments.js";
import { findStudentPhoto } from "./photo.js";
import { readStudentDetails } from "./student-list.js";

type Tx = Prisma.TransactionClient;
/** Lines of the same moment are shown in this order. */
const NO_DETAILS = { paidAt: null, receivedBy: null, senderName: null, card: null, cheque: null };
const TYPES = ["REGISTRATION", "FEE", "PAYMENT", "CONCESSION", "REVERSAL", "REFUND"] as const;

interface Line {
  id: string;
  type: (typeof TYPES)[number];
  /** A calendar day in India, as YYYY-MM-DD. */
  date: string;
  createdAt: Date;
  particulars: string;
  /** What the line is worth. Negative when the total fee was lowered. */
  amount: Prisma.Decimal;
  /**
   * Money received is in Dr, and money taken back by a reversal or refunded in Cr. Fee changes and concessions are in neither, and
   * so is a cheque that is not cleared.
   */
  debit: Prisma.Decimal | null;
  credit: Prisma.Decimal | null;
  narration: string | null;
  mode: string | null;
  /** The current name of the payment mode, also of one the workspace added. */
  modeName?: string;
  paidOnline: boolean;
  ledger: { name: string; bankAccount: string | null; company: string | null } | null;
  utr: string | null;
  transNo: string | null;
  fileCount: number;
  createdBy: string | null;
  reversedOn: string | null;
  canBeReversed: boolean;
  /** When the money was taken, who took it, and the details of its mode. Empty on older payments. */
  paidAt: Date | null;
  receivedBy: string | null;
  senderName: string | null;
  card: { type: string; last4: string; approvalNumber: string } | null;
  cheque: { number: string; date: string; bank: string; status: string; statusOn: string | null } | null;
  /** A concession that was given together with this payment and still counts. */
  concession: Prisma.Decimal | null;
  /** What was entered in the extra fields of the payment form. Only on payments that have some. */
  customFields?: FieldAnswer[];
}

/** Verified registration payments. They are read from Payment, so the same money is never in two tables. */
const registrationLines = async (tx: Tx, organizationId: string, studentId: string): Promise<Line[]> => {
  const payments = await tx.payment.findMany({
    where: { organizationId, studentId, stage: "REGISTRATION", status: "VERIFIED" },
    select: {
      id: true, amount: true, amountPaid: true, paidOn: true, createdAt: true, utr: true, proofFileKey: true,
      verifiedBy: { select: { name: true } }, paymentLink: { select: { id: true } }, paymentAttempt: { select: { razorpayOrderId: true } },
    },
  });
  return payments.flatMap(({ id, createdAt, paidOn, utr, proofFileKey, verifiedBy, paymentLink, paymentAttempt, ...payment }) => {
    const amount = payment.amountPaid ?? payment.amount, paidOnline = Boolean(paymentLink ?? paymentAttempt?.razorpayOrderId);
    if (!amount.greaterThan(0)) return [];
    return [{
      id, type: "REGISTRATION" as const, date: istDay(paidOn ?? createdAt), createdAt, particulars: "Registration Fee",
      amount, debit: amount, credit: null, narration: null, mode: null, paidOnline, ledger: null, utr, transNo: utr,
      fileCount: proofFileKey ? 1 : 0, createdBy: verifiedBy?.name ?? (paidOnline ? "Online payment" : null),
      reversedOn: null, canBeReversed: false, concession: null, ...NO_DETAILS,
    }];
  });
};

/** Refunds of money above the registration fee. The payment itself stays on its own line. */
const refundLines = async (tx: Tx, organizationId: string, studentId: string): Promise<Line[]> => {
  const refunds = await tx.studentRefund.findMany({
    where: { organizationId, studentId, decision: "REFUND", recordedAt: { not: null } },
    select: { id: true, amount: true, paidOn: true, utr: true, note: true, recordedAt: true, recordedBy: { select: { name: true } } },
  });
  return refunds.map(({ id, amount, paidOn, utr, note, recordedAt, recordedBy }) => ({
    id, type: "REFUND" as const, date: paidOn!.toISOString().slice(0, 10), createdAt: recordedAt!, particulars: "Refund of extra registration payment",
    amount: amount!, debit: null, credit: amount!, narration: note, mode: null, paidOnline: false, ledger: null, utr, transNo: utr,
    fileCount: 1, createdBy: recordedBy?.name ?? null, reversedOn: null, canBeReversed: false, concession: null, ...NO_DETAILS,
  }));
};

const consultancyLines = async (tx: Tx, organizationId: string, studentId: string, isCancelled: boolean): Promise<Line[]> => {
  const modeNames = await optionNames(tx, organizationId, "payment-mode");
  const answers = await readPaymentAnswers(tx, organizationId, studentId);
  const entries = await tx.consultancyEntry.findMany({
    where: { organizationId, studentId },
    select: {
      id: true, type: true, entryDate: true, createdAt: true, particulars: true, amount: true, narration: true, receiptNumber: true,
      paidAt: true, receivedBy: true, senderName: true, cardType: true, cardLast4: true, approvalNumber: true,
      chequeNumber: true, chequeDate: true, chequeBank: true, chequeStatus: true, chequeStatusAt: true,
      mode: true, modeOption: { select: { label: true } }, utr: true, fileKeys: true, requestId: true, reversedAt: true,
      ledger: { select: { name: true, bankAccount: true, company: true } }, createdBy: { select: { name: true } }, reverses: { select: { type: true, chequeStatus: true } },
    },
  });
  return entries.map(({ entryDate, receiptNumber, fileKeys, requestId, reversedAt, createdBy, reverses, cardType, cardLast4, approvalNumber, chequeNumber, chequeDate, chequeBank, chequeStatus, chequeStatusAt, modeOption, ...entry }) => ({
    ...entry,
    ...(answers.has(entry.id) ? { customFields: answers.get(entry.id) } : {}),
    modeName: modeOption?.label ?? (entry.mode ? modeNames.get(entry.mode) : undefined),
    card: cardType ? { type: cardType, last4: cardLast4!, approvalNumber: approvalNumber! } : null,
    cheque: chequeStatus
      ? { number: chequeNumber!, date: chequeDate!.toISOString().slice(0, 10), bank: chequeBank!, status: chequeStatus, statusOn: chequeStatusAt && istDay(chequeStatusAt) }
      : null,
    date: entryDate.toISOString().slice(0, 10),
    debit: entry.type === "PAYMENT" && countsAsPaid(chequeStatus) ? entry.amount : null,
    credit: reverses?.type === "PAYMENT" && countsAsPaid(reverses.chequeStatus) ? entry.amount : null,
    paidOnline: false,
    transNo: receiptNumber === null ? null : receiptNo(receiptNumber),
    // The stored locations are for the server only.
    fileCount: fileKeys.length,
    createdBy: createdBy.name,
    reversedOn: reversedAt && istDay(reversedAt),
    canBeReversed: !isCancelled && !reversedAt && chequeStatus !== "BOUNCED" && (entry.type === "PAYMENT" || entry.type === "CONCESSION"),
    concession: entry.type === "PAYMENT"
      ? (entries.find((other) => other.type === "CONCESSION" && other.requestId === requestId && !other.reversedAt)?.amount ?? null)
      : null,
  }));
};

/** The student's fee history, oldest first. Balance is the money received so far, including the registration fee. */
export const getStatement = (user: ConsultancyUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const { cancelledAt } = await findConsultancyStudent(tx, user, studentId);
    const student = await tx.student.findFirst({ where: { id: studentId, organizationId }, select: { dob: true } });
    const lines = [
      ...(await registrationLines(tx, organizationId, studentId)),
      ...(await consultancyLines(tx, organizationId, studentId, Boolean(cancelledAt))),
      ...(await refundLines(tx, organizationId, studentId)),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.getTime() - b.createdAt.getTime() || TYPES.indexOf(a.type) - TYPES.indexOf(b.type));
    let balance = new Prisma.Decimal(0);
    return {
      student: {
        ...(await readStudentDetails(tx, organizationId, studentId)),
        dateOfBirth: student?.dob ?? null,
        hasPhoto: Boolean(await findStudentPhoto(tx, organizationId, studentId)),
        isCancelled: Boolean(cancelledAt),
      },
      fee: await readFeeTotals(tx, organizationId, studentId),
      lines: lines.map(({ createdAt: _order, ...line }) => {
        balance = balance.plus(line.debit ?? 0).minus(line.credit ?? 0);
        return { ...line, balance };
      }),
    };
  });

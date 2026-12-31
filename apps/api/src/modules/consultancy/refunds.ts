import { istDay } from "@crm/shared";
import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { inRupees, lockStudentPayments, readRegistrationFee, REGISTRATION_FEE, toPublicFee } from "../payments/registration-fee.js";
import { notifyRole } from "../payments/service.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { MAX_PAYMENT_PROOF_BYTES } from "../student/upload.js";
import type { ConsultancyUser } from "./access.js";
import { amount, indiaToday, readFeeTotals } from "./fees.js";
import { notifyPaymentChange } from "./notices.js";
import { KEPT, REFUNDED, REGISTRATION_RECEIVED, studentMoneyFrom, UNROUNDED_DUES } from "./receivable-list.js";
import { cleanUtr, isUtrUsed, lockUtr } from "./utr.js";

type Tx = Prisma.TransactionClient;
/** `isAdmin`: the Organization Admin decides and records nothing. Everybody else records and decides nothing. */
export type RefundUser = Pick<ConsultancyUser, "organizationId" | "userId" | "ownOnly"> & { isAdmin: boolean };

const STATUSES = ["PENDING_DECISION", "APPROVED", "REFUNDED", "KEPT"] as const;
export type RefundStatus = (typeof STATUSES)[number];

const search = z.string().trim().max(100).optional();
export const refundListSchema = z
  .object({
    search,
    status: z.enum(STATUSES).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const refundSummarySchema = z.object({ search }).strict();

const text = z.string().trim().min(1).max(500);
export const refundDecisionSchema = z
  .object({
    decision: z.enum(["REFUND", "KEEP"]),
    remark: text,
    /** The extra amount and the open decision that the Admin was looking at. */
    amount,
    currentDecisionId: z.string().min(1).max(64).nullable(),
    /** The Admin saw what will be due after the refund. */
    confirmed: z.boolean().default(false),
  })
  .strict();
export const refundKeptSchema = z.object({ note: text }).strict();
export const refundPaidSchema = z
  .object({
    amount: amount.refine((value) => Number(value) > 0),
    paidOn: z.iso.date().refine((value) => value <= indiaToday()),
    utr: z.string().transform(cleanUtr).pipe(z.string().min(1).max(100)),
    note: text,
  })
  .strict();

const decisionSelect = {
  id: true, studentId: true, decision: true, extraAmount: true, remark: true, decidedAt: true, replacedAt: true,
  amount: true, paidOn: true, utr: true, note: true, recordedAt: true, decidedById: true, recordedById: true,
  decidedBy: { select: { name: true } }, recordedBy: { select: { name: true } },
} satisfies Prisma.StudentRefundSelect;
type Decision = Prisma.StudentRefundGetPayload<{ select: typeof decisionSelect }>;
const isOpen = ({ recordedAt, replacedAt }: Pick<Decision, "recordedAt" | "replacedAt">) => !recordedAt && !replacedAt;

interface RefundItem {
  /** Of the decision. Before one is made there is none. */
  id: string | null;
  status: RefundStatus;
  amount: Prisma.Decimal;
  /** Kept, but Accounts has not written its note yet. */
  notePending: boolean;
  /** Extra money that arrived after the open decision. It needs its own decision later. */
  addedSince: Prisma.Decimal | null;
  decision: Decision | null;
}

/** The extra amount that still needs a step, then everything that is finished. `unsettled` is calculated live. */
export const toRefundItems = (unsettled: Prisma.Decimal, decisions: Decision[]): RefundItem[] => {
  const open = decisions.find(isOpen), items: RefundItem[] = [];
  if (open) {
    const added = unsettled.minus(open.extraAmount);
    items.push({
      id: open.id, status: open.decision === "REFUND" ? "APPROVED" : "KEPT", amount: open.extraAmount, notePending: open.decision === "KEEP",
      addedSince: added.greaterThan(0) ? added : null, decision: open,
    });
  } else if (unsettled.greaterThan(0))
    items.push({ id: null, status: "PENDING_DECISION", amount: unsettled, notePending: false, addedSince: null, decision: null });
  const done = decisions.filter(({ recordedAt }) => recordedAt).sort((a, b) => b.recordedAt!.getTime() - a.recordedAt!.getTime());
  return [
    ...items,
    ...done.map((row) => ({ id: row.id, status: row.decision === "REFUND" ? ("REFUNDED" as const) : ("KEPT" as const), amount: row.amount!, notePending: false, addedSince: null, decision: row })),
  ];
};

export const readDecisions = (tx: Tx, organizationId: string, studentId: string) =>
  tx.studentRefund.findMany({ where: { organizationId, studentId }, orderBy: [{ decidedAt: "desc" }, { id: "desc" }], select: decisionSelect });

/** What is due now and after the refund. Below zero when the student paid more than the full fee. */
const dueColumns = (due: Prisma.Decimal | null, { status, amount: value }: Pick<RefundItem, "status" | "amount">) => ({
  dueNow: due && Number(due),
  dueAfterRefund: due && (status === "PENDING_DECISION" || status === "APPROVED") ? Number(due.plus(value)) : null,
});

interface ExtraStudent {
  studentId: string; fullName: string; registrationId: string; phone: string; counsellor: string | null;
  received: Prisma.Decimal; refunded: Prisma.Decimal; kept: Prisma.Decimal; totalFee: Prisma.Decimal | null; due: Prisma.Decimal | null;
}
const STEP: Record<RefundStatus, number> = { PENDING_DECISION: 0, APPROVED: 1, KEPT: 3, REFUNDED: 3 };

/**
 * Every step of every student who paid more than the registration fee. Nobody is added by hand: the student is here
 * because of the verified payments. Cancelled students are left out, because their fees are frozen.
 */
const readRows = async (tx: Tx, user: RefundUser, words: string | undefined) => {
  const { organizationId } = user, like = words && `%${words.replace(/[\\%_]/g, "\\$&")}%`;
  const students = await tx.$queryRaw<ExtraStudent[]>`
    SELECT s."id" AS "studentId", s."fullName", s."registrationId", s."phone", co."name" AS "counsellor",
      ${REGISTRATION_RECEIVED} AS "received", ${REFUNDED} AS "refunded", ${KEPT} AS "kept", ca."totalFee", ${UNROUNDED_DUES} AS "due"
    ${studentMoneyFrom(organizationId)}
    WHERE s."organizationId" = ${organizationId} AND s."cancelledAt" IS NULL AND ${REGISTRATION_RECEIVED} > ${REGISTRATION_FEE}
      ${user.ownOnly ? Prisma.sql`AND l."assignedEmployeeId" = ${user.userId}` : Prisma.empty}
      ${like ? Prisma.sql`AND (s."fullName" ILIKE ${like} OR s."registrationId" ILIKE ${like} OR s."phone" ILIKE ${like})` : Prisma.empty}
    ORDER BY s."fullName", s."id"`;
  const decisions = await tx.studentRefund.findMany({ where: { organizationId, replacedAt: null, studentId: { in: students.map(({ studentId }) => studentId) } }, select: decisionSelect });
  const rows = students.flatMap((student) => {
    const unsettled = student.received.minus(student.refunded).minus(REGISTRATION_FEE).minus(student.kept);
    return toRefundItems(unsettled, decisions.filter(({ studentId }) => studentId === student.studentId)).map((item) => ({
      key: item.id ?? student.studentId,
      studentId: student.studentId,
      fullName: student.fullName,
      registrationId: student.registrationId,
      counsellor: student.counsellor,
      totalFee: student.totalFee && Number(student.totalFee),
      /** Everything received for the registration fee, before refunds. */
      registrationReceived: Number(student.received),
      amount: Number(item.amount),
      addedSince: item.addedSince && Number(item.addedSince),
      status: item.status,
      notePending: item.notePending,
      ...dueColumns(student.due, item),
      decidedAt: item.decision?.decidedAt ?? null,
      recordedAt: item.decision?.recordedAt ?? null,
    }));
  });
  const step = (row: (typeof rows)[number]) => (row.notePending ? 2 : STEP[row.status]);
  return rows.sort((a, b) => step(a) - step(b) || (b.recordedAt?.getTime() ?? 0) - (a.recordedAt?.getTime() ?? 0));
};

export const listRefunds = (user: RefundUser, { search: words, status, page, pageSize }: z.infer<typeof refundListSchema>) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const rows = (await readRows(tx, user, words)).filter((row) => !status || row.status === status);
    return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
  });

export const refundSummary = (user: RefundUser, { search: words }: z.infer<typeof refundSummarySchema>) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const rows = await readRows(tx, user, words);
    const of = (status: RefundStatus) => {
      const matches = rows.filter((row) => row.status === status);
      return { count: matches.length, amount: Number(matches.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0))) };
    };
    return { pendingDecision: of("PENDING_DECISION"), approved: of("APPROVED"), refunded: of("REFUNDED"), kept: of("KEPT") };
  });

/** A student this person may not see is reported as missing, and so is one whose registration is cancelled. */
const findStudent = async (tx: Tx, user: RefundUser, studentId: string) => {
  const student = await tx.student.findFirst({
    where: { id: studentId, organizationId: user.organizationId, cancelledAt: null, ...(user.ownOnly ? { lead: { assignedToId: user.userId } } : {}) },
    select: { id: true, fullName: true, registrationId: true },
  });
  if (!student) throw new ApiError(404, "NOT_FOUND", "This student is not in Refunds. The registration may have been cancelled. Refresh the list.");
  return student;
};

const readCase = async (tx: Tx, user: RefundUser, studentId: string) => {
  const { organizationId } = user;
  const student = await findStudent(tx, user, studentId);
  const fee = await readRegistrationFee(tx, organizationId, studentId);
  const full = await readFeeTotals(tx, organizationId, studentId);
  const decisions = await readDecisions(tx, organizationId, studentId);
  const payments = await tx.payment.findMany({
    where: { organizationId, studentId, stage: "REGISTRATION", status: "VERIFIED" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true, amount: true, amountPaid: true, paidOn: true, createdAt: true, utr: true, proofFileKey: true,
      paymentLink: { select: { id: true } }, paymentAttempt: { select: { razorpayOrderId: true, account: { select: { name: true } } } },
    },
  });
  const items = toRefundItems(fee.unsettled, decisions), [current] = items;
  const hasOpenStep = Boolean(current && !current.decision?.recordedAt);
  return {
    ...student,
    /** Everything received for the registration fee, before refunds. */
    received: Number(fee.paid.plus(fee.refunded)),
    registration: toPublicFee(fee),
    /** What a new decision would be about. */
    unsettled: Number(fee.unsettled),
    totalFee: full.totalFee && Number(full.totalFee),
    dueNow: full.dues && Number(full.dues),
    /** If the whole unsettled amount is refunded. */
    dueAfterRefund: full.dues && Number(full.dues.plus(fee.unsettled)),
    canDecide: user.isAdmin && fee.unsettled.greaterThan(0),
    canRecord: !user.isAdmin && Boolean(decisions.find(isOpen)),
    /** Waiting for the Admin or for Accounts. Null when everything is finished. */
    current: hasOpenStep
      ? { id: current!.id, status: current!.status, amount: Number(current!.amount), notePending: current!.notePending, addedSince: current!.addedSince && Number(current!.addedSince), ...dueColumns(full.dues, current!) }
      : null,
    payments: payments.map(({ id, paidOn, createdAt, utr, proofFileKey, paymentLink, paymentAttempt, ...payment }) => ({
      id,
      date: paidOn ?? createdAt,
      amount: Number(payment.amountPaid ?? payment.amount),
      mode: paymentLink || paymentAttempt?.razorpayOrderId ? "Online (Razorpay)" : (paymentAttempt?.account.name ?? "Receipt"),
      reference: utr,
      hasFile: Boolean(proofFileKey),
    })),
    /** Every decision, newest first, also those that were changed. */
    history: decisions.map((row) => ({
      id: row.id,
      decision: row.decision,
      extraAmount: Number(row.extraAmount),
      remark: row.remark,
      decidedBy: row.decidedBy.name,
      decidedAt: row.decidedAt,
      replacedAt: row.replacedAt,
      amount: row.amount && Number(row.amount),
      paidOn: row.paidOn,
      utr: row.utr,
      note: row.note,
      recordedBy: row.recordedBy?.name ?? null,
      recordedAt: row.recordedAt,
    })),
  };
};
export const getRefundCase = (user: RefundUser, studentId: string) => tenantTransaction(user.organizationId, (tx) => readCase(tx, user, studentId));

/** The Admin decides about everything that is unsettled now. Until Accounts records it, the decision can be changed. */
export const decideRefund = async (user: RefundUser, studentId: string, input: z.infer<typeof refundDecisionSchema>) => {
  if (!user.isAdmin) throw new ApiError(403, "FORBIDDEN", "Only your Organization Admin can decide what happens to an extra amount.");
  return tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    await findStudent(tx, user, studentId);
    await lockStudentPayments(tx, organizationId, studentId);
    const { fullName } = await findStudent(tx, user, studentId);
    const { unsettled } = await readRegistrationFee(tx, organizationId, studentId);
    const open = (await readDecisions(tx, organizationId, studentId)).find(isOpen);
    // A second click on the same form.
    if (open && open.decidedById === userId && open.decision === input.decision && open.remark === input.remark && open.extraAmount.equals(input.amount) && unsettled.equals(input.amount))
      return readCase(tx, user, studentId);
    if ((open?.id ?? null) !== input.currentDecisionId)
      throw new ApiError(409, "DECISION_CHANGED", "This was decided or recorded meanwhile. Check the present status and try again.");
    if (!unsettled.greaterThan(0)) throw new ApiError(409, "NO_EXTRA_AMOUNT", "This student has no extra amount left to decide.");
    if (!unsettled.equals(input.amount))
      throw new ApiError(409, "EXTRA_CHANGED", `The extra amount is ${inRupees(unsettled)} now. Check the payments and decide again.`);
    const isRefund = input.decision === "REFUND";
    if (isRefund && !input.confirmed) {
      const { dues } = await readFeeTotals(tx, organizationId, studentId);
      throw new ApiError(409, "CONFIRM_REFUND", dues
        ? `${inRupees(dues)} of the full fee is due now. After a refund of ${inRupees(unsettled)}, ${inRupees(dues.plus(unsettled))} will be due. Confirm to continue.`
        : `Confirm that ${inRupees(unsettled)} should be refunded.`);
    }

    if (open) await tx.studentRefund.update({ where: { id: open.id, organizationId }, data: { replacedAt: new Date() }, select: { id: true } });
    const { id } = await tx.studentRefund.create({
      data: { organizationId, studentId, decision: input.decision, extraAmount: unsettled, remark: input.remark, decidedById: userId },
      select: { id: true },
    });
    await tx.auditLog.create({
      // The remark is in the history of the case.
      data: { organizationId, actorUserId: userId, action: "refund.decided", recordType: "Student", recordId: studentId, metadata: { refundId: id, decision: input.decision, amount: unsettled.toFixed(2), replaces: open?.id ?? null } },
    });
    await notifyRole(tx, organizationId, "ACCOUNTS", "refund.decided", {
      studentId, link: "/consultancy/refunds",
      message: `${fullName}: ${isRefund ? `a refund of ${inRupees(unsettled)} is approved. After paying it, record it in Refunds.` : `the extra ${inRupees(unsettled)} is kept in the fee. Add your note in Refunds.`}`,
    });
    return readCase(tx, user, studentId);
  });
};

/** Refuses the record, or returns the open decision, or null when this person already saved the same thing. */
const checkOpen = async (tx: Tx, user: RefundUser, refundId: string, decision: Decision["decision"], isSame: (row: Decision) => boolean) => {
  if (user.isAdmin) throw new ApiError(403, "FORBIDDEN", "Organization Admins decide about extra amounts. Accounts records them.");
  const row = await tx.studentRefund.findFirst({ where: { id: refundId, organizationId: user.organizationId, decision }, select: decisionSelect });
  if (!row) throw new ApiError(404, "NOT_FOUND", "This decision was not found. Refresh the list and try again.");
  await findStudent(tx, user, row.studentId);
  if (row.recordedAt) {
    if (row.recordedById === user.userId && isSame(row)) return { row, isSaved: true };
    throw new ApiError(409, "ALREADY_RECORDED", "This is already recorded. Refresh the page to see it.");
  }
  if (row.replacedAt) throw new ApiError(409, "DECISION_CHANGED", "The Organization Admin changed this decision. Check the present status before you do anything.");
  return { row, isSaved: false };
};

const findStudentOf = (tx: Tx, user: RefundUser, refundId: string) =>
  tx.studentRefund.findFirst({ where: { id: refundId, organizationId: user.organizationId }, select: { studentId: true } });

const finish = async (tx: Tx, user: RefundUser, row: Decision, data: Pick<Prisma.StudentRefundUncheckedUpdateInput, "amount" | "paidOn" | "utr" | "fileKey" | "note">) => {
  const { organizationId, userId } = user;
  await tx.studentRefund.update({ where: { id: row.id, organizationId }, data: { ...data, recordedById: userId, recordedAt: new Date() }, select: { id: true } });
  await tx.auditLog.create({
    data: {
      organizationId, actorUserId: userId, action: row.decision === "REFUND" ? "refund.paid" : "refund.kept", recordType: "Student", recordId: row.studentId,
      metadata: { refundId: row.id, amount: new Prisma.Decimal(String(data.amount)).toFixed(2) },
    },
  });
};
const tellAdmins = async (tx: Tx, organizationId: string, studentId: string, type: string, forStaff: string) => {
  const student = await tx.student.findFirst({ where: { id: studentId, organizationId }, select: { fullName: true } });
  await notifyRole(tx, organizationId, "CRM_ORGANIZATION_ADMIN", type, { studentId, link: "/consultancy/refunds", message: `${student?.fullName}: ${forStaff}` });
};

/** Accounts closes a Keep decision with its note. No amount changes, because the money already counts in the full fee. */
export const recordKept = (user: RefundUser, refundId: string, { note }: z.infer<typeof refundKeptSchema>) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user, isSame = (row: Decision) => row.note === note;
    const { row: { studentId } } = await checkOpen(tx, user, refundId, "KEEP", isSame);
    await lockStudentPayments(tx, organizationId, studentId);
    const { row, isSaved } = await checkOpen(tx, user, refundId, "KEEP", isSame);
    if (!isSaved) {
      await finish(tx, user, row, { amount: row.extraAmount, note });
      const kept = `${inRupees(row.extraAmount)} paid above the registration fee is kept in the full fee.`;
      await notifyPaymentChange(tx, organizationId, studentId, "refund.kept", { forStudent: `The ${kept} It is not refunded.`, forStaff: kept });
      await tellAdmins(tx, organizationId, studentId, "refund.kept", kept);
    }
    return readCase(tx, user, studentId);
  });

/**
 * Accounts records a refund that it already paid. It sends no money. The original payment stays, and the refund is
 * taken off everywhere the registration money is read.
 */
export const recordRefund = async (user: RefundUser, refundId: string, input: z.infer<typeof refundPaidSchema>, file: Buffer) => {
  const { organizationId } = user, isSame = (row: Decision) => row.utr?.toLowerCase() === input.utr.toLowerCase() && row.amount!.equals(input.amount);
  /** Runs before the upload and again under the locks. */
  const check = async (tx: Tx) => {
    const { row, isSaved } = await checkOpen(tx, user, refundId, "REFUND", isSame);
    if (isSaved) return { row, isSaved };
    const { unsettled } = await readRegistrationFee(tx, organizationId, row.studentId), most = Prisma.Decimal.min(row.extraAmount, unsettled);
    if (most.lessThan(input.amount)) throw new ApiError(409, "ABOVE_EXTRA_AMOUNT", `The refund cannot be more than the approved extra amount of ${inRupees(most)}.`);
    if (await isUtrUsed(tx, organizationId, input.utr))
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR is already on another payment or refund. Enter the UTR of the refund itself, not of the student's payment.");
    return { row, isSaved };
  };
  // Refuse a bad request before uploading. The upload runs outside a transaction because it can be slow.
  const first = await tenantTransaction(organizationId, check), { studentId } = first.row;
  if (first.isSaved) return getRefundCase(user, studentId);
  if (!file.length) throw new ApiError(400, "FILE_REQUIRED", "Add the proof of the refund.");
  const { fileKey } = await storeStudentFile({ organizationId, studentId, file, maxBytes: MAX_PAYMENT_PROOF_BYTES });
  try {
    const { result, isNew } = await tenantTransaction(organizationId, async (tx) => {
      await lockStudentPayments(tx, organizationId, studentId);
      await lockUtr(tx, organizationId, input.utr);
      const { row, isSaved } = await check(tx);
      if (!isSaved) {
        await finish(tx, user, row, { amount: input.amount, paidOn: new Date(input.paidOn), utr: input.utr, fileKey, note: input.note });
        const refunded = `${inRupees(new Prisma.Decimal(input.amount))} paid above the registration fee was refunded.`, { dues } = await readFeeTotals(tx, organizationId, studentId);
        const due = dues?.greaterThan(0) ? ` ${inRupees(dues)} of the full fee is due now.` : "";
        await notifyPaymentChange(tx, organizationId, studentId, "refund.paid", { forStudent: `The ${refunded}${due} The proof is on your Payments page.`, forStaff: `${refunded}${due}` });
        await tellAdmins(tx, organizationId, studentId, "refund.paid", `${refunded}${due}`);
      }
      return { result: await readCase(tx, user, studentId), isNew: !isSaved };
    });
    if (!isNew) await removeStoredFile(fileKey);
    return result;
  } catch (error) {
    await removeStoredFile(fileKey);
    // The lock and the check come first, so this is only the last line of defence.
    if ((error as { code?: string }).code === "P2002") throw new ApiError(409, "UTR_ALREADY_USED", "This UTR is already on another refund. Check the number.");
    throw error;
  }
};

/** The stored location is for the server only and must never be sent to the browser. */
const requireFile = (fileKey: string | null | undefined) => {
  if (!fileKey) throw new ApiError(404, "NOT_FOUND", "This file was not found.");
  return fileKey;
};
export const findRefundFile = (user: RefundUser, refundId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const row = await findStudentOf(tx, user, refundId);
    if (!row) return requireFile(null);
    await findStudent(tx, user, row.studentId);
    return requireFile((await tx.studentRefund.findFirst({ where: { id: refundId, organizationId: user.organizationId }, select: { fileKey: true } }))?.fileKey);
  });
/** A proof of the registration money that the extra amount comes from. */
export const findExtraPaymentFile = (user: RefundUser, studentId: string, paymentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    await findStudent(tx, user, studentId);
    return requireFile((await tx.payment.findFirst({ where: { id: paymentId, studentId, organizationId: user.organizationId, stage: "REGISTRATION", status: "VERIFIED" }, select: { proofFileKey: true } }))?.proofFileKey);
  });

/** What the student may know: the status, and the reference and proof of a refund. Never a remark, a note or a name. */
export const toStudentRefunds = (unsettled: Prisma.Decimal, decisions: Decision[]) =>
  toRefundItems(unsettled, decisions).flatMap((item) => {
    const { decision } = item, isPaid = item.status === "REFUNDED";
    const row = (id: string, status: RefundStatus, value: Prisma.Decimal) => ({
      id, status, amount: Number(value),
      date: isPaid ? istDay(decision!.paidOn!) : null,
      reference: isPaid ? decision!.utr : null,
      file: isPaid ? `/api/student/me/payments/refunds/${decision!.id}/proof` : null,
    });
    return [
      ...(item.addedSince ? [row("added", "PENDING_DECISION", item.addedSince)] : []),
      row(item.id ?? "pending", item.status, item.amount),
    ];
  });

import { Prisma } from "../../generated/prisma/client.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { handoffVerifiedStudent } from "../admissions/payment-handoff.js";
import { findConsultancyUtr, findOtherRegistrationUtr, isUtrInRefund, lockUtr } from "../consultancy/utr.js";
import { inRupees, lockStudentPayments, openForReceipt, readRegistrationFee, REGISTRATION_FEE } from "./registration-fee.js";

type Decision = "VERIFIED" | "REJECTED";
export const canUserDecidePayment = (role: string | undefined, scope: string) =>
  role !== undefined && role !== "CRM_ORGANIZATION_ADMIN" && scope !== "NONE";

/** Amounts are stored with two decimals, so anything smaller would be saved as zero. */
export const MIN_PAYMENT_AMOUNT = 0.01;

export const hasSubmittedPaymentProof = (payment: {
  amount: number | { toString(): string };
  proofFileKey: string;
}) => Number(payment.amount) > 0 && Boolean(payment.proofFileKey.trim());

/** Older registrations left empty pending rows. They are not payments and are never listed. */
export const isListedPayment = (payment: {
  status: string;
  amount: number | { toString(): string };
  proofFileKey: string;
}) => payment.status !== "PENDING" || hasSubmittedPaymentProof(payment);

/** What students sent themselves. Payments through Razorpay are confirmed by Razorpay, so nobody checks them. */
export const SENT_BY_STUDENT = {
  amount: { gt: 0 },
  proofFileKey: { not: "" },
  paymentLink: { is: null },
  OR: [{ paymentAttempt: { is: null } }, { paymentAttempt: { is: { razorpayOrderId: null } } }],
} satisfies Prisma.PaymentWhereInput;

/** Either one opens Student Receipts and decides there. */
export const RECEIPT_PERMISSIONS = ["consultancy:verify-receipts", "payments:verify"] as const;

export const paymentDecisionNotifications = (input: {
  organizationId: string;
  paymentId: string;
  studentId: string;
  decision: Decision;
  reason?: string;
  studentUserId: string | null;
  counsellorUserId: string | null;
  decidedAt?: Date;
  /** For a part payment. Without it the message says that registration is done. */
  message?: string;
}) =>
  [
    ...new Set(
      [input.studentUserId, input.counsellorUserId].filter((id): id is string =>
        Boolean(id),
      ),
    ),
  ].map((userId) => ({
    organizationId: input.organizationId,
    userId,
    type: `payment.registration_${input.decision.toLowerCase()}`,
    payload: {
      paymentId: input.paymentId,
      studentId: input.studentId,
      link:
        userId === input.studentUserId
          ? "/student-portal"
          : `/dashboard/students/${encodeURIComponent(input.studentId)}`,
      message:
        input.decision === "REJECTED"
          ? `Registration payment rejected: ${input.reason!.trim()}`
          : input.message ?? `Registration done · ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(input.decidedAt ?? new Date())}`,
    },
  }));

/** Sends one notification to every active user with this role. */
export const notifyRole = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  role: "ACCOUNTS" | "CRM_ORGANIZATION_ADMIN",
  type: string,
  payload: Record<string, string>,
) => {
  const users = await tx.user.findMany({
    where: { organizationId, status: "ACTIVE", role },
    select: { id: true },
  });
  if (users.length)
    await tx.notification.createMany({
      data: users.map(({ id }) => ({ organizationId, userId: id, type, payload })),
    });
};

export const findDecisionLookup = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  code: Decision,
) => {
  const lookup = await tx.lookupValue.findFirst({
    where: {
      organizationId,
      category: "payment.verification_decision",
      code,
      isActive: true,
    },
    select: { id: true },
  });
  if (!lookup)
    throw new ApiError(
      500,
      "PAYMENT_DECISION_LOOKUP_MISSING",
      "Payment decision lookup is missing. Run the organization lookup seed.",
    );
  return lookup;
};

/** Hands a paid student to Admission, and tells the admins when no employee can take an application. */
export const handoffToAdmission = async (
  tx: Prisma.TransactionClient,
  input: { organizationId: string; studentId: string; actorUserId: string | null },
) => {
  const { unassigned } = await handoffVerifiedStudent(tx, input);
  if (unassigned)
    await notifyRole(tx, input.organizationId, "CRM_ORGANIZATION_ADMIN", "admission.application_unassigned", {
      studentId: input.studentId,
      message: "A paid student's application has no Admission employee. Give someone access to the college.",
    });
};

const decisionTime = (date: Date) =>
  new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(date);

/**
 * Everything that follows a verified registration payment, whether Accounts or Razorpay confirmed it. Call it after the
 * payment is saved. The next steps open only when the whole fee is verified, and they open once.
 */
export const afterRegistrationPayment = async (
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    studentId: string;
    paymentId: string;
    amount: Prisma.Decimal | number;
    studentUserId: string | null;
    counsellorUserId: string | null;
    actorUserId: string | null;
    updateAuthorId: string;
    decidedAt: Date;
  },
) => {
  const { organizationId, studentId, decidedAt } = input;
  const lookup = await findDecisionLookup(tx, organizationId, "VERIFIED");
  const { paid, unsettled } = await readRegistrationFee(tx, organizationId, studentId);
  const isFull = paid.greaterThanOrEqualTo(REGISTRATION_FEE);
  // Students confirmed before the fee could be paid in parts already have this date and keep it.
  const completedNow = isFull && (await tx.student.updateMany({
    where: { id: studentId, organizationId, registrationCompletedAt: null },
    data: { registrationCompletedAt: decidedAt },
  })).count === 1;
  const received = `${inRupees(input.amount)} received for the registration fee. ${isFull ? "The fee is fully paid." : `${inRupees(Math.max(0, REGISTRATION_FEE - Number(paid)))} is left to pay.`}`;
  const notifications = paymentDecisionNotifications({ ...input, decision: "VERIFIED", message: completedNow ? undefined : received });
  if (notifications.length)
    await tx.notification.createMany({ data: notifications });
  await tx.studentUpdate.create({
    data: {
      organizationId,
      studentId,
      typeId: lookup.id,
      title: completedNow ? "Registration done" : "Registration payment received",
      message: completedNow ? `Your registration payment was verified on ${decisionTime(decidedAt)}.` : received,
      createdById: input.updateAuthorId,
    },
  });
  if (completedNow) await handoffToAdmission(tx, { organizationId, studentId, actorUserId: input.actorUserId });
  if (unsettled.greaterThan(0)) {
    const student = await tx.student.findFirst({ where: { id: studentId, organizationId }, select: { fullName: true } });
    await notifyRole(tx, organizationId, "CRM_ORGANIZATION_ADMIN", "refund.decision_needed", {
      studentId, link: "/consultancy/refunds",
      message: `${student?.fullName ?? "A student"} has paid ${inRupees(unsettled)} more than the registration fee. Open Refunds to decide whether it is refunded or kept.`,
    });
  }
};

export const listAccountPayments = async (
  organizationId: string,
  status?: string,
) => {
  if (status && !["PENDING", "VERIFIED", "REJECTED"].includes(status))
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Choose Pending, Verified or Rejected.",
    );
  const rows = await tenantPrisma.payment.findMany({
    where: {
      organizationId,
      stage: "REGISTRATION",
      ...(status ? { status: status as never } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      studentId: true,
      stage: true,
      amount: true,
      amountPaid: true,
      paidOn: true,
      utr: true,
      proofFileKey: true,
      attemptNo: true,
      status: true,
      remarks: true,
      rejectionReason: true,
      createdAt: true,
      student: {
        select: { fullName: true, registrationId: true, phone: true },
      },
      proofs: {
        orderBy: { uploadedAt: "desc" },
        take: 1,
        select: { uploadedAt: true },
      },
      paymentLink: { select: { id: true } },
      paymentAttempt: { select: { razorpayOrderId: true, account: { select: { name: true } } } },
    },
  });
  return rows.filter(isListedPayment).map(({ proofs, paymentLink, paymentAttempt, ...payment }) => ({
    ...payment,
    paidOnline: Boolean(paymentLink ?? paymentAttempt?.razorpayOrderId),
    receivedIn: paymentAttempt?.account.name ?? null,
    submittedAt: proofs[0]?.uploadedAt ?? payment.paidOn ?? payment.createdAt,
  }));
};

export const accountPaymentCounts = async (organizationId: string) => {
  const rows = await tenantPrisma.payment.groupBy({
    by: ["status"],
    where: { organizationId, stage: "REGISTRATION" },
    _count: { _all: true },
  });
  const counts = rows.reduce<Record<string, number>>(
    (out, row) => ({ ...out, [row.status]: row._count._all }),
    {},
  );
  counts.PENDING = (
    await listAccountPayments(organizationId, "PENDING")
  ).length;
  return counts;
};

export const verifyPayment = (input: {
  organizationId: string;
  actorUserId: string;
  paymentId: string;
  decision: Decision;
  utr?: string;
  amountPaid?: number;
  reason?: string;
  /**
   * Set for a decision made in Student Receipts. It also takes the older Remaining Fee receipts, and money above the
   * registration fee when staff confirm that it arrived.
   */
  receipts?: { ownOnly: boolean; moneyArrived: boolean };
}) => {
  const { receipts } = input;
  if (input.decision === "REJECTED" && !input.reason?.trim())
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Enter a reason for rejection.",
    );
  if (
    input.decision === "VERIFIED" &&
    (!input.utr?.trim() ||
      !Number.isFinite(input.amountPaid) ||
      input.amountPaid! < MIN_PAYMENT_AMOUNT)
  )
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Enter a real UTR and an amount of at least ₹0.01.",
    );
  return tenantTransaction(input.organizationId, async (tx) => {
    const actor = await tx.user.findFirst({
      where: {
        id: input.actorUserId,
        organizationId: input.organizationId,
        status: "ACTIVE",
      },
      select: { role: true },
    });
    if (!actor)
      throw new ApiError(
        403,
        "FORBIDDEN",
        "This user cannot decide payment reviews.",
      );
    const { getUserEffectivePermissionScope } =
      await import("../../lib/access/effective-permissions.js");
    let mayDecide = false;
    for (const permission of receipts ? RECEIPT_PERMISSIONS : ["payments:verify"])
      mayDecide ||= canUserDecidePayment(
        actor.role,
        await getUserEffectivePermissionScope(
          tx as unknown as import("../../generated/prisma/client.js").PrismaClient,
          input.organizationId,
          input.actorUserId,
          permission,
        ),
      );
    if (!mayDecide)
      throw new ApiError(
        403,
        "FORBIDDEN",
        receipts
          ? "You can view receipts but cannot verify or reject them. This needs the Verify Student Receipts permission, and Organization Admins cannot do it."
          : "You need the payments:verify permission to approve or reject payments.",
      );
    // Payments of one student are decided one at a time, so together they cannot pass the registration fee.
    const owner = await tx.payment.findFirst({
      where: {
        id: input.paymentId,
        organizationId: input.organizationId,
        ...(receipts && SENT_BY_STUDENT),
        ...(receipts?.ownOnly ? { student: { lead: { assignedToId: input.actorUserId } } } : {}),
      },
      select: { studentId: true },
    });
    if (receipts && !owner)
      throw new ApiError(404, "NOT_FOUND", "This receipt was not found. Refresh the list and try again.");
    if (owner) await lockStudentPayments(tx, input.organizationId, owner.studentId);
    const payment = await tx.payment.findFirst({
      where: {
        id: input.paymentId,
        organizationId: input.organizationId,
        ...(receipts ? {} : { stage: "REGISTRATION" as const }),
        status: "PENDING",
      },
      select: {
        id: true,
        studentId: true,
        stage: true,
        amount: true,
        proofFileKey: true,
        student: {
          select: {
            fullName: true,
            registrationId: true,
            userId: true,
            cancelledAt: true,
            lead: { select: { assignedToId: true } },
          },
        },
      },
    });
    if (payment && !hasSubmittedPaymentProof(payment))
      throw new ApiError(
        409,
        "PAYMENT_PROOF_REQUIRED",
        "This payment has no submitted proof to review.",
      );
    if (!payment)
      throw new ApiError(
        409,
        "PAYMENT_ALREADY_REVIEWED",
        "This registration payment has already been reviewed.",
      );
    const amountDiffers =
      input.decision === "VERIFIED" &&
      Number(payment.amount) !== input.amountPaid;
    if (amountDiffers && !input.reason?.trim())
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Explain why the received amount differs from the submitted amount.",
      );
    let above = new Prisma.Decimal(0);
    if (input.decision === "VERIFIED") {
      if (receipts && payment.student.cancelledAt)
        throw new ApiError(409, "REGISTRATION_CANCELLED", "This registration is cancelled, so no payment can be added. You can still reject the receipt.");
      const most = openForReceipt(await readRegistrationFee(tx, input.organizationId, payment.studentId), payment);
      above = Prisma.Decimal.max(0, new Prisma.Decimal(input.amountPaid!).minus(most));
      if (above.greaterThan(0) && !receipts)
        throw new ApiError(
          409,
          "ABOVE_REGISTRATION_FEE",
          `This would take the registration fee above ${inRupees(REGISTRATION_FEE)}. Up to ${inRupees(most)} can be approved for this payment here. If more money arrived, open Student Receipts.`,
        );
      if (above.greaterThan(0) && !(receipts!.moneyArrived && input.reason?.trim()))
        throw new ApiError(
          409,
          "CONFIRM_ABOVE_FEE",
          `This is ${inRupees(above)} above the registration fee of ${inRupees(REGISTRATION_FEE)}. Check the bank statement, confirm that this money arrived and write a remark.`,
        );
    }
    const normalizedUtr = input.utr?.trim();
    if (input.decision === "VERIFIED" && normalizedUtr) {
      await lockUtr(tx, input.organizationId, normalizedUtr);
      if (await findConsultancyUtr(tx, input.organizationId, normalizedUtr))
        throw new ApiError(
          409,
          "UTR_ALREADY_USED",
          "This UTR has already been used for a consultancy payment.",
        );
      if (await isUtrInRefund(tx, input.organizationId, normalizedUtr))
        throw new ApiError(409, "UTR_ALREADY_USED", "This UTR belongs to a refund that was paid to a student, not to a payment. Check the receipt.");
      const other = await findOtherRegistrationUtr(tx, input.organizationId, normalizedUtr, payment.id);
      if (other?.status === "VERIFIED")
        throw new ApiError(
          409,
          "UTR_ALREADY_USED",
          "This UTR has already been used for a verified registration payment.",
        );
    }
    const lookup = await findDecisionLookup(
      tx,
      input.organizationId,
      input.decision,
    );
    const decidedAt = new Date();
    // An older Remaining Fee receipt becomes a registration payment, the only kind that every total reads.
    const moved = payment.stage === "REMAINING" && input.decision === "VERIFIED"
      ? {
          stage: "REGISTRATION" as const,
          attemptNo: ((await tx.payment.findFirst({ where: { organizationId: input.organizationId, studentId: payment.studentId, stage: "REGISTRATION" }, orderBy: { attemptNo: "desc" }, select: { attemptNo: true } }))?.attemptNo ?? 0) + 1,
        }
      : {};
    const updated = await tx.payment.updateMany({
      where: {
        id: payment.id,
        organizationId: input.organizationId,
        status: "PENDING",
      },
      data: {
        ...moved,
        status: input.decision,
        utr: normalizedUtr || undefined,
        amountPaid: input.decision === "VERIFIED" ? input.amountPaid : null,
        rejectionReason:
          input.decision === "REJECTED" ? input.reason?.trim() : null,
        remarks: input.reason?.trim() || null,
        verifiedById: input.actorUserId,
        verifiedAt: decidedAt,
      },
    });
    if (updated.count !== 1)
      throw new ApiError(
        409,
        "PAYMENT_ALREADY_REVIEWED",
        "This registration payment has already been reviewed.",
      );
    await tx.paymentVerification.create({
      data: {
        organizationId: input.organizationId,
        paymentId: payment.id,
        decisionId: lookup.id,
        utr: normalizedUtr || null,
        remarks: input.reason?.trim() || null,
        decidedById: input.actorUserId,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: `accounts.registration_payment_${input.decision.toLowerCase()}`,
        recordType: "Payment",
        recordId: payment.id,
        metadata: { studentId: payment.studentId, ...(above.greaterThan(0) ? { aboveFee: above.toFixed(2) } : {}) },
      },
    });
    // The attempt the student paid with, if this receipt came from one.
    await tx.paymentAttempt.updateMany({
      where: { organizationId: input.organizationId, paymentId: payment.id, status: "SUBMITTED" },
      data: input.decision === "VERIFIED"
        ? { status: "PAID", finishedAt: decidedAt }
        : { status: "FAILED", finishedAt: decidedAt, failReason: `Rejected by Accounts: ${input.reason!.trim()}`.slice(0, 500) },
    });
    const outcome = {
      organizationId: input.organizationId,
      paymentId: payment.id,
      studentId: payment.studentId,
      studentUserId: payment.student.userId,
      counsellorUserId: payment.student.lead?.assignedToId ?? null,
      decidedAt,
    };
    if (input.decision === "VERIFIED") {
      await afterRegistrationPayment(tx, {
        ...outcome,
        amount: input.amountPaid!,
        actorUserId: input.actorUserId,
        updateAuthorId: input.actorUserId,
      });
    } else {
      const notifications = paymentDecisionNotifications({
        ...outcome,
        decision: "REJECTED",
        reason: input.reason,
      });
      if (notifications.length)
        await tx.notification.createMany({ data: notifications });
    }
    return {
      id: payment.id,
      status: input.decision,
      amount: Number(payment.amount),
      amountPaid: input.decision === "VERIFIED" ? input.amountPaid : null,
      amountDiffers,
      registrationConfirmed: Boolean((await tx.student.findFirst({ where: { id: payment.studentId, organizationId: input.organizationId }, select: { registrationCompletedAt: true } }))?.registrationCompletedAt),
    };
  }).catch((error: unknown) => {
    const dbError = error as {
      code?: string;
      constraint?: string;
      meta?: { target?: string[]; constraint?: string };
    };
    if (
      (dbError.code === "23505" || dbError.code === "P2002") &&
      (dbError.constraint === "Payment_verified_registration_utr_unique" ||
        dbError.meta?.constraint ===
          "Payment_verified_registration_utr_unique" ||
        dbError.meta?.target?.includes(
          "Payment_verified_registration_utr_unique",
        ))
    )
      throw new ApiError(
        409,
        "UTR_ALREADY_USED",
        "This UTR has already been used for a verified registration payment.",
      );
    throw error;
  });
};

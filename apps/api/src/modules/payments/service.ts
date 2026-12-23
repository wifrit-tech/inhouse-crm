import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { handoffVerifiedStudent } from "../admissions/payment-handoff.js";

type Decision = "VERIFIED" | "REJECTED";
export const canUserDecidePayment = (role: string | undefined, scope: string) =>
  role !== undefined && role !== "CRM_ORGANIZATION_ADMIN" && scope !== "NONE";

export const hasSubmittedPaymentProof = (payment: { amount: number | { toString(): string }; proofFileKey: string }) =>
  Number(payment.amount) > 0 && Boolean(payment.proofFileKey.trim());

export const paymentDecisionNotifications = (input: {
  organizationId: string;
  paymentId: string;
  studentId: string;
  decision: Decision;
  reason?: string;
  studentUserId: string | null;
  counsellorUserId: string | null;
}) => [...new Set([input.studentUserId, input.counsellorUserId].filter((id): id is string => Boolean(id)))].map((userId) => ({
  organizationId: input.organizationId,
  userId,
  type: `payment.registration_${input.decision.toLowerCase()}`,
    payload: {
    paymentId: input.paymentId,
    studentId: input.studentId,
    link: userId === input.studentUserId
      ? "/student/portal#payment-proof"
      : `/dashboard/students/${encodeURIComponent(input.studentId)}`,
    message: input.decision === "REJECTED"
      ? `Registration payment rejected: ${input.reason!.trim()}`
      : "Registration confirmed.",
  },
}));

export const listAccountPayments = async (organizationId: string, status?: string) => {
  const rows = await tenantPrisma.payment.findMany({
    where: {
      organizationId,
      stage: "REGISTRATION",
      ...(status === "NOT_SUBMITTED"
        ? { OR: [{ amount: { lte: 0 } }, { proofFileKey: "" }] }
        : status === "PENDING"
          ? { status: "PENDING", amount: { gt: 0 } }
          : status ? { status: status as never } : {}),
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
    },
  });
  return status === "PENDING" ? rows.filter(hasSubmittedPaymentProof) : rows;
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
  counts.PENDING = (await listAccountPayments(organizationId, "PENDING")).length;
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
}) => {
  if (input.decision === "REJECTED" && !input.reason?.trim()) throw new ApiError(400, "VALIDATION_ERROR", "Enter a reason for rejection.");
  if (input.decision === "VERIFIED" && (!input.utr?.trim() || !Number.isFinite(input.amountPaid) || input.amountPaid! <= 0)) throw new ApiError(400, "VALIDATION_ERROR", "Enter a real UTR and an amount greater than zero.");
  return tenantTransaction(input.organizationId, async (tx) => {
    const actor = await tx.user.findFirst({
      where: { id: input.actorUserId, organizationId: input.organizationId, status: "ACTIVE" },
      select: { role: true },
    });
    if (!actor)
      throw new ApiError(403, "FORBIDDEN", "This user cannot decide payment reviews.");
    const { getUserEffectivePermissionScope } = await import("../../lib/access/effective-permissions.js");
    if (!canUserDecidePayment(actor.role, await getUserEffectivePermissionScope(tx as unknown as import("../../generated/prisma/client.js").PrismaClient, input.organizationId, input.actorUserId, "payments:verify")))
      throw new ApiError(403, "FORBIDDEN", "You need the payments:verify permission to approve or reject payments.");
    const payment = await tx.payment.findFirst({
      where: {
        id: input.paymentId,
        organizationId: input.organizationId,
        stage: "REGISTRATION",
        status: "PENDING",
      },
      select: {
        id: true,
        studentId: true,
        amount: true,
        proofFileKey: true,
        student: {
          select: {
            fullName: true,
            registrationId: true,
            userId: true,
            lead: { select: { assignedToId: true } },
          },
        },
      },
    });
    if (payment && !hasSubmittedPaymentProof(payment))
      throw new ApiError(409, "PAYMENT_PROOF_REQUIRED", "This payment has no submitted proof to review.");
    if (!payment)
      throw new ApiError(
        409,
        "PAYMENT_ALREADY_REVIEWED",
        "This registration payment has already been reviewed.",
      );
    const amountDiffers = input.decision === "VERIFIED" && Number(payment.amount) !== input.amountPaid;
    if (amountDiffers && !input.reason?.trim())
      throw new ApiError(400, "VALIDATION_ERROR", "Explain why the received amount differs from the submitted amount.");
    const lookup = await tx.lookupValue.findFirst({ where: { organizationId: input.organizationId, category: "payment.verification_decision", code: input.decision, isActive: true }, select: { id: true } });
    if (!lookup) throw new ApiError(500, "PAYMENT_DECISION_LOOKUP_MISSING", "Payment decision lookup is missing. Run the organization lookup seed.");
    const updated = await tx.payment.updateMany({
      where: {
        id: payment.id,
        organizationId: input.organizationId,
        status: "PENDING",
      },
      data: {
        status: input.decision,
        utr: input.utr?.trim() || undefined,
        amountPaid: input.decision === "VERIFIED" ? input.amountPaid : null,
        rejectionReason:
          input.decision === "REJECTED" ? input.reason?.trim() : null,
        remarks: input.reason?.trim() || null,
        verifiedById: input.actorUserId,
        verifiedAt: new Date(),
      },
    });
    if (updated.count !== 1)
      throw new ApiError(
        409,
        "PAYMENT_ALREADY_REVIEWED",
        "This registration payment has already been reviewed.",
      );
    await tx.paymentVerification.create({ data: { organizationId: input.organizationId, paymentId: payment.id, decisionId: lookup.id, utr: input.utr?.trim() || null, remarks: input.reason?.trim() || null, decidedById: input.actorUserId } });
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: `accounts.registration_payment_${input.decision.toLowerCase()}`,
        recordType: "Payment",
        recordId: payment.id,
        metadata: { studentId: payment.studentId },
      },
    });
    const notifications = paymentDecisionNotifications({
      organizationId: input.organizationId,
      paymentId: payment.id,
      studentId: payment.studentId,
      decision: input.decision,
      reason: input.reason,
      studentUserId: payment.student.userId,
      counsellorUserId: payment.student.lead?.assignedToId ?? null,
    });
    if (notifications.length) await tx.notification.createMany({ data: notifications });
    if (input.decision === "VERIFIED")
      await handoffVerifiedStudent(tx, {
        organizationId: input.organizationId,
        studentId: payment.studentId,
        actorUserId: input.actorUserId,
      });
    return {
      id: payment.id,
      status: input.decision,
      amount: Number(payment.amount),
      amountPaid: input.decision === "VERIFIED" ? input.amountPaid : null,
      amountDiffers,
      registrationConfirmed: input.decision === "VERIFIED",
    };
  });
};

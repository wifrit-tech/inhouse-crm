import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { listActiveOrganizationIds, tenantTransaction } from "../../lib/prisma.js";
import { razorpayGateway, type PaymentLinkGateway, type RemotePaymentLink } from "./razorpay-client.js";
import { lockStudentPayments } from "./registration-fee.js";
import { afterRegistrationPayment, notifyRole } from "./service.js";

type Tx = Prisma.TransactionClient;
/**
 * Payment links can no longer be created. Everything here settles and shows the ones that already exist.
 * Students now pay through attempt-service.ts.
 */
type CounsellorActor = { organizationId: string; userId: string };

const STAGE = "REGISTRATION" as const;

export const paymentLinkSelect = {
  id: true,
  stage: true,
  amount: true,
  status: true,
  shortUrl: true,
  expiresAt: true,
  createdAt: true,
} satisfies Prisma.PaymentLinkSelect;

export const toPublicPaymentLink = (link: Prisma.PaymentLinkGetPayload<{ select: typeof paymentLinkSelect }>) => ({
  ...link,
  amount: Number(link.amount),
  shortUrl: link.status === "ACTIVE" ? link.shortUrl : null,
});

export const hasOpenPaymentLink = async (tx: Tx, organizationId: string, studentId: string) =>
  Boolean(await tx.paymentLink.findFirst({
    where: { organizationId, studentId, stage: STAGE, status: { in: ["CREATING", "ACTIVE"] } },
    select: { id: true },
  }));

const writeLinkAudit = (tx: Tx, input: {
  organizationId: string;
  linkId: string;
  studentId: string;
  actorUserId: string | null;
  action: string;
  details?: Record<string, string>;
}) =>
  tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: input.action,
      recordType: "PaymentLink",
      recordId: input.linkId,
      metadata: { studentId: input.studentId, ...input.details },
    },
  });

const requireAssignedLink = async (actor: CounsellorActor, studentId: string, linkId: string) => {
  const link = await tenantTransaction(actor.organizationId, (tx) =>
    tx.paymentLink.findFirst({
      where: { id: linkId, studentId, organizationId: actor.organizationId, student: { lead: { assignedToId: actor.userId } } },
      select: { status: true, razorpayLinkId: true },
    }));
  if (!link) throw new ApiError(404, "NOT_FOUND", "Payment link not found.");
  if (!link.razorpayLinkId)
    throw new ApiError(409, "PAYMENT_LINK_NOT_READY", "This payment link was never created at Razorpay. Refresh the page.");
  return { status: link.status, razorpayLinkId: link.razorpayLinkId };
};

export const checkPaymentLink = async (
  actor: CounsellorActor,
  studentId: string,
  linkId: string,
  gateway: PaymentLinkGateway = razorpayGateway,
) => {
  await requireAssignedLink(actor, studentId, linkId);
  return syncPaymentLink(actor.organizationId, linkId, { actorUserId: actor.userId, gateway });
};

/** For a student returning from Razorpay. It is always their own latest link, so the request names none. */
export const checkOwnPaymentLink = async (
  organizationId: string,
  userId: string,
  gateway: PaymentLinkGateway = razorpayGateway,
) => {
  const link = await tenantTransaction(organizationId, (tx) =>
    tx.paymentLink.findFirst({
      where: { organizationId, razorpayLinkId: { not: null }, student: { userId } },
      orderBy: { createdAt: "desc" },
      select: paymentLinkSelect,
    }));
  if (!link) throw new ApiError(404, "NOT_FOUND", "Payment link not found.");
  // A closed link already has its result, so Razorpay is not asked again.
  return link.status === "ACTIVE" ? syncPaymentLink(organizationId, link.id, { actorUserId: userId, gateway }) : toPublicPaymentLink(link);
};

export const cancelPaymentLink = async (
  actor: CounsellorActor,
  studentId: string,
  linkId: string,
  gateway: PaymentLinkGateway = razorpayGateway,
) => {
  const { status, razorpayLinkId } = await requireAssignedLink(actor, studentId, linkId);
  if (status !== "ACTIVE")
    throw new ApiError(409, "PAYMENT_LINK_CLOSED", "This payment link is no longer active. Refresh the page.");
  // Razorpay refuses to cancel a link that was just paid. The sync below then records the payment instead.
  await gateway.cancel(razorpayLinkId).catch(() => undefined);
  const link = await syncPaymentLink(actor.organizationId, linkId, { actorUserId: actor.userId, gateway });
  if (link.status === "ACTIVE")
    throw new ApiError(502, "PAYMENT_LINK_NOT_CANCELLED", "Razorpay did not cancel this link. Try again in a minute.");
  return link;
};

/** A code that is safe to log. Error messages may contain request data. */
export const failureCode = (error: unknown) => {
  const { reason, code } = (error ?? {}) as { reason?: string; code?: string };
  return reason ?? code ?? "UNKNOWN";
};

/** Webhook lookup: the signed event names a Razorpay link, not an organization. */
export const findLinkByRazorpayId = async (razorpayLinkId: string, listOrganizations = listActiveOrganizationIds) => {
  for (const organizationId of await listOrganizations()) {
    const link = await tenantTransaction(organizationId, (tx) =>
      tx.paymentLink.findFirst({ where: { organizationId, razorpayLinkId }, select: { id: true } }));
    if (link) return { organizationId, linkId: link.id };
  }
  return null;
};

/**
 * The only way a link changes after creation. The webhook, Check status, a returning student and the
 * background check all call it. Razorpay's own record decides the result, and repeating a call changes nothing.
 */
export const syncPaymentLink = async (
  organizationId: string,
  linkId: string,
  options: { actorUserId?: string; gateway?: PaymentLinkGateway } = {},
) => {
  const stored = await tenantTransaction(organizationId, (tx) =>
    tx.paymentLink.findFirst({ where: { id: linkId, organizationId }, select: { razorpayLinkId: true, studentId: true } }));
  if (!stored?.razorpayLinkId) throw new ApiError(404, "NOT_FOUND", "Payment link not found.");
  const remote = await (options.gateway ?? razorpayGateway).fetch(stored.razorpayLinkId);
  return tenantTransaction(organizationId, async (tx) => {
    await lockStudentPayments(tx, organizationId, stored.studentId);
    const link = await loadLinkForUpdate(tx, organizationId, linkId);
    await applyRemoteLink(tx, link, remote, options.actorUserId ?? null);
    return toPublicPaymentLink(await tx.paymentLink.findFirstOrThrow({ where: { id: linkId, organizationId }, select: paymentLinkSelect }));
  });
};

const loadLinkForUpdate = (tx: Tx, organizationId: string, linkId: string) =>
  tx.paymentLink.findFirstOrThrow({
    where: { id: linkId, organizationId },
    select: {
      id: true,
      organizationId: true,
      studentId: true,
      amount: true,
      status: true,
      razorpayLinkId: true,
      createdById: true,
      student: {
        select: {
          fullName: true,
          userId: true,
          cancelledAt: true,
          lead: { select: { assignedToId: true } },
          payments: { where: { stage: STAGE }, orderBy: { attemptNo: "desc" }, select: { attemptNo: true, status: true } },
        },
      },
    },
  });
type LockedLink = Awaited<ReturnType<typeof loadLinkForUpdate>>;

const applyRemoteLink = async (tx: Tx, link: LockedLink, remote: RemotePaymentLink, actorUserId: string | null) => {
  await tx.paymentLink.update({ where: { id: link.id, organizationId: link.organizationId }, data: { lastCheckedAt: new Date() } });
  if (link.status === "PAID" || link.status === "REVIEW") return;
  if (remote.status === "paid" || remote.amount_paid > 0) return settlePaidLink(tx, link, remote, actorUserId);
  if (link.status !== "ACTIVE" || (remote.status !== "expired" && remote.status !== "cancelled")) return;
  const expired = remote.status === "expired";
  await tx.paymentLink.update({ where: { id: link.id, organizationId: link.organizationId }, data: { status: expired ? "EXPIRED" : "CANCELLED" } });
  await writeLinkAudit(tx, { ...link, linkId: link.id, actorUserId, action: expired ? "payment_link.expired" : "payment_link.cancelled" });
};

const reviewReasonFor = (link: LockedLink, remote: RemotePaymentLink) => {
  const due = Math.round(Number(link.amount) * 100);
  if (remote.id !== link.razorpayLinkId) return "LINK_MISMATCH";
  if (remote.status !== "paid" || remote.currency !== "INR" || remote.amount !== due || remote.amount_paid !== due) return "AMOUNT_MISMATCH";
  if (link.status !== "ACTIVE") return "LINK_CLOSED";
  if (link.student.cancelledAt) return "REGISTRATION_CANCELLED";
  if (link.student.payments.some(({ status }) => status === "VERIFIED")) return "ALREADY_PAID";
  return null;
};

const settlePaidLink = async (tx: Tx, link: LockedLink, remote: RemotePaymentLink, actorUserId: string | null) => {
  const captured = remote.payments?.find(({ status }) => status === "captured");
  const reviewReason = reviewReasonFor(link, remote);
  if (reviewReason) return markForReview(tx, link, reviewReason, captured?.payment_id ?? null, actorUserId);
  // Razorpay lists a payment only once it is captured. Until then the link stays active and is checked again.
  if (!captured) return;
  await confirmPayment(tx, link, captured.payment_id, actorUserId);
};

const markForReview = async (tx: Tx, link: LockedLink, reviewReason: string, razorpayPaymentId: string | null, actorUserId: string | null) => {
  const { organizationId, studentId } = link;
  await tx.paymentLink.update({ where: { id: link.id, organizationId }, data: { status: "REVIEW", reviewReason, razorpayPaymentId } });
  await writeLinkAudit(tx, { organizationId, studentId, linkId: link.id, actorUserId, action: "payment_link.needs_review", details: { reviewReason } });
  await notifyRole(tx, organizationId, "ACCOUNTS", "payment.online_needs_review", {
    studentId,
    message: `An online payment for ${link.student.fullName} could not be confirmed (${reviewReason.toLowerCase().replaceAll("_", " ")}). Check it in Razorpay and refund it if needed.`,
  });
};

const confirmPayment = async (tx: Tx, link: LockedLink, razorpayPaymentId: string, actorUserId: string | null) => {
  const { organizationId, studentId, student } = link;
  const paidAt = new Date();
  const payment = await tx.payment.create({
    data: {
      organizationId,
      studentId,
      stage: STAGE,
      amount: link.amount,
      amountPaid: link.amount,
      paidOn: paidAt,
      utr: razorpayPaymentId,
      proofFileKey: "",
      attemptNo: (student.payments[0]?.attemptNo ?? 0) + 1,
      status: "VERIFIED",
      verifiedAt: paidAt,
      remarks: "Paid online through Razorpay",
    },
    select: { id: true },
  });
  await tx.paymentLink.update({ where: { id: link.id, organizationId }, data: { status: "PAID", razorpayPaymentId, paymentId: payment.id } });
  await writeLinkAudit(tx, { organizationId, studentId, linkId: link.id, actorUserId, action: "payment_link.paid", details: { paymentId: payment.id, razorpayPaymentId } });
  await afterRegistrationPayment(tx, {
    amount: link.amount,
    organizationId,
    studentId,
    paymentId: payment.id,
    studentUserId: student.userId,
    counsellorUserId: student.lead?.assignedToId ?? null,
    actorUserId,
    updateAuthorId: link.createdById,
    decidedAt: paidAt,
  });
  await notifyRole(tx, organizationId, "ACCOUNTS", "payment.online_received", {
    paymentId: payment.id,
    studentId,
    message: `${student.fullName} paid ₹${Number(link.amount).toLocaleString("en-IN")} online. No review is needed.`,
  });
};

import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { razorpayPayments } from "./razorpay-client.js";

const VIEWER_ROLES = ["ACCOUNTS", "CRM_ORGANIZATION_ADMIN"];

/** Payment permissions can be granted to other roles, but these details are only for Accounts and the admin. */
const requireViewer = async (organizationId: string, userId: string) => {
  const user = await tenantPrisma.user.findFirst({ where: { id: userId, organizationId, status: "ACTIVE" }, select: { role: true } });
  if (!user || !VIEWER_ROLES.includes(user.role))
    throw new ApiError(403, "FORBIDDEN", "Only Accounts and the organization administrator can view online payment details.");
};

export const getOnlinePaymentDetails = async (organizationId: string, userId: string, paymentId: string) => {
  await requireViewer(organizationId, userId);
  const link = await tenantPrisma.paymentLink.findFirst({
    where: { organizationId, paymentId },
    select: {
      razorpayLinkId: true,
      razorpayPaymentId: true,
      student: { select: { fullName: true, registrationId: true } },
      createdBy: { select: { name: true } },
      payment: { select: { amount: true, amountPaid: true, status: true, verifiedAt: true } },
    },
  });
  const attempt = link ? null : await tenantPrisma.paymentAttempt.findFirst({
    where: { organizationId, paymentId, razorpayOrderId: { not: null } },
    select: {
      razorpayOrderId: true,
      razorpayPaymentId: true,
      student: { select: { fullName: true, registrationId: true } },
      payment: { select: { amount: true, amountPaid: true, status: true, verifiedAt: true } },
    },
  });
  const online = link ?? attempt;
  if (!online?.payment) throw new ApiError(404, "NOT_FOUND", "Online payment not found.");
  const { payment } = online;
  // The saved details are still useful when Razorpay does not answer.
  const live = online.razorpayPaymentId ? await razorpayPayments.fetch(online.razorpayPaymentId).catch(() => null) : null;
  const bank = live?.acquirer_data;
  return {
    studentName: online.student.fullName,
    registrationId: online.student.registrationId,
    amount: Number(payment.amountPaid ?? payment.amount),
    status: payment.status,
    paidAt: live?.created_at ? new Date(live.created_at * 1000) : payment.verifiedAt,
    method: live?.method ?? null,
    razorpayPaymentId: online.razorpayPaymentId,
    razorpayLinkId: link?.razorpayLinkId ?? null,
    razorpayOrderId: attempt?.razorpayOrderId ?? null,
    bankReference: bank?.rrn ?? bank?.bank_transaction_id ?? bank?.upi_transaction_id ?? null,
    /** Who made the old payment link. Students start payments themselves now. */
    createdBy: link?.createdBy.name ?? null,
    razorpayReachable: Boolean(live),
  };
};

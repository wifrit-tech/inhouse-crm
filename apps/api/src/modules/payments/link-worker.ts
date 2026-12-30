import { closeUnpaid, syncOrder } from "./attempt-service.js";
import type { OrderGateway } from "./razorpay-orders.js";
import { listActiveOrganizationIds, tenantTransaction } from "../../lib/prisma.js";
import { failureCode, syncPaymentLink } from "./link-service.js";
import { razorpayConfigured, type PaymentLinkGateway } from "./razorpay-client.js";

const SWEEP_INTERVAL_MS = 10 * 60 * 1000;
const BATCH_SIZE = 50;

/** Catches missed webhooks, and closes links whose creation never finished so they stop blocking new ones. */
export const sweepPaymentLinks = async (organizationId: string, now: Date, gateway?: PaymentLinkGateway) => {
  const links = await tenantTransaction(organizationId, async (tx) => {
    await tx.paymentLink.updateMany({
      where: { organizationId, status: "CREATING", createdAt: { lt: new Date(now.getTime() - SWEEP_INTERVAL_MS) } },
      data: { status: "FAILED" },
    });
    return tx.paymentLink.findMany({
      where: { organizationId, status: "ACTIVE" },
      orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
      take: BATCH_SIZE,
      select: { id: true },
    });
  });
  for (const { id } of links)
    await syncPaymentLink(organizationId, id, { gateway }).catch((error) =>
      console.error("PAYMENT_LINK_CHECK_FAILED", { organizationId, linkId: id, code: failureCode(error) }));
};

/** Razorpay can still confirm a payment for three days after it was reported as failed. */
const LATE_RESULT_MS = 3 * 24 * 60 * 60 * 1000;

/** Catches missed webhooks for payments made in the portal, and gives back the amounts of those that were never paid. */
export const sweepPaymentAttempts = async (organizationId: string, now: Date, gateway?: OrderGateway) => {
  const attempts = await tenantTransaction(organizationId, async (tx) => {
    await closeUnpaid(tx, organizationId, now);
    return tx.paymentAttempt.findMany({
      where: {
        organizationId,
        razorpayOrderId: { not: null },
        OR: [{ status: { in: ["STARTED", "PROCESSING"] } }, { status: { in: ["FAILED", "CLOSED"] }, createdAt: { gt: new Date(now.getTime() - LATE_RESULT_MS) } }],
      },
      orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
      take: BATCH_SIZE,
      select: { razorpayOrderId: true },
    });
  });
  if (!gateway && !razorpayConfigured()) return;
  for (const orderId of new Set(attempts.map(({ razorpayOrderId }) => razorpayOrderId!)))
    await syncOrder(organizationId, orderId, { gateway, now }).catch((error) =>
      console.error("PAYMENT_CHECK_FAILED", { organizationId, code: failureCode(error) }));
};

export const startPaymentLinkWorker = () => {
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      for (const organizationId of await listActiveOrganizationIds()) {
        await sweepPaymentAttempts(organizationId, new Date());
        if (razorpayConfigured()) await sweepPaymentLinks(organizationId, new Date());
      }
    } catch (error) {
      console.error("PAYMENT_LINK_SWEEP_FAILED", failureCode(error));
    } finally {
      running = false;
    }
  };
  void sweep();
  const timer = setInterval(() => void sweep(), SWEEP_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
};

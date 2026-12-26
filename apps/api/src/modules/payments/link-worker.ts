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

export const startPaymentLinkWorker = () => {
  if (!razorpayConfigured()) return () => {};
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      for (const organizationId of await listActiveOrganizationIds()) await sweepPaymentLinks(organizationId, new Date());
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

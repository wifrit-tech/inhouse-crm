import type { RequestHandler } from "express";
import Razorpay from "razorpay";
import { z } from "zod";
import { findOrganizationByOrder, syncOrder } from "./attempt-service.js";
import { failureCode, findLinkByRazorpayId, syncPaymentLink } from "./link-service.js";

const HANDLED_EVENTS = new Set(["payment_link.paid", "payment_link.expired", "payment_link.cancelled"]);
const ORDER_EVENTS = new Set(["payment.authorized", "payment.captured", "payment.failed", "order.paid"]);

const eventSchema = z.object({ event: z.string() });
const linkEventSchema = z.object({
  payload: z.object({ payment_link: z.object({ entity: z.object({ id: z.string().min(1).max(100) }) }) }),
});

const orderEventSchema = z.object({
  payload: z.object({ payment: z.object({ entity: z.object({ order_id: z.string().max(100).nullish() }) }) }),
});

const signatureIsValid = (rawBody: Buffer, signature: string | undefined, secret: string | undefined) =>
  Boolean(signature && secret) && Razorpay.validateWebhookSignature(rawBody.toString("utf8"), signature!, secret!);

const parseJson = (rawBody: Buffer): unknown => {
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    return null;
  }
};

export type RazorpayWebhookOptions = {
  findLink?: (razorpayLinkId: string) => ReturnType<typeof findLinkByRazorpayId>;
  syncLink?: (organizationId: string, linkId: string) => Promise<unknown>;
  findOrder?: (razorpayOrderId: string) => ReturnType<typeof findOrganizationByOrder>;
  syncOrder?: (organizationId: string, razorpayOrderId: string) => Promise<unknown>;
  logCode?: (code: string) => void;
};

/** The event only says which link or order changed. The sync then reads the result from Razorpay, so repeats are harmless. */
export const createRazorpayWebhookHandler = (
  secret: string | undefined,
  options: RazorpayWebhookOptions = {},
): RequestHandler => async (req, res) => {
  const logCode = options.logCode ?? ((code: string) => console.error(code));
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!signatureIsValid(rawBody, req.get("x-razorpay-signature"), secret)) {
    res.status(401).json({ success: false });
    return;
  }
  const body = parseJson(rawBody);
  const event = eventSchema.safeParse(body);
  if (event.success && ORDER_EVENTS.has(event.data.event)) {
    try {
      // Payments of old links and of other systems have orders that are not ours. They are only acknowledged.
      const orderId = orderEventSchema.safeParse(body).data?.payload.payment.entity.order_id;
      const organizationId = orderId ? await (options.findOrder ?? findOrganizationByOrder)(orderId) : null;
      if (orderId && organizationId) await (options.syncOrder ?? syncOrder)(organizationId, orderId);
      res.status(200).json({ success: true });
    } catch (error) {
      logCode(`RAZORPAY_WEBHOOK_FAILED ${failureCode(error)}`);
      res.status(503).json({ success: false });
    }
    return;
  }
  if (event.success && !HANDLED_EVENTS.has(event.data.event)) {
    res.status(200).json({ success: true });
    return;
  }
  const linkEvent = linkEventSchema.safeParse(body);
  if (!event.success || !linkEvent.success) {
    res.status(400).json({ success: false });
    return;
  }
  try {
    const link = await (options.findLink ?? findLinkByRazorpayId)(linkEvent.data.payload.payment_link.entity.id);
    if (link) await (options.syncLink ?? syncPaymentLink)(link.organizationId, link.linkId);
    else logCode("RAZORPAY_LINK_UNKNOWN");
    res.status(200).json({ success: true });
  } catch (error) {
    // Razorpay sends the event again after a failed reply.
    logCode(`RAZORPAY_WEBHOOK_FAILED ${failureCode(error)}`);
    res.status(503).json({ success: false });
  }
};

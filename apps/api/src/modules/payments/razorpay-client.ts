import Razorpay from "razorpay";
import { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { env } from "../../lib/tokens.js";

const REQUEST_TIMEOUT_MS = 8_000;

const remoteLinkSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["created", "partially_paid", "expired", "cancelled", "paid"]),
  amount: z.coerce.number().int(),
  amount_paid: z.coerce.number().int(),
  currency: z.string(),
  short_url: z.url(),
  payments: z
    .array(z.object({ payment_id: z.string().min(1), amount: z.coerce.number().int(), status: z.string() }))
    .nullish(),
});
export type RemotePaymentLink = z.infer<typeof remoteLinkSchema>;

export type PaymentLinkGateway = {
  create: (input: { referenceId: string; amountInPaise: number; studentName: string; expiresAt: Date }) => Promise<RemotePaymentLink>;
  fetch: (razorpayLinkId: string) => Promise<RemotePaymentLink>;
  cancel: (razorpayLinkId: string) => Promise<RemotePaymentLink>;
};

export const razorpayConfigured = () => Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

const client = () => {
  if (!razorpayConfigured())
    throw new ApiError(503, "ONLINE_PAYMENTS_UNAVAILABLE", "Online payments are not set up. Contact your administrator.");
  return new Razorpay({ key_id: env.RAZORPAY_KEY_ID!, key_secret: env.RAZORPAY_KEY_SECRET });
};

/** The SDK rejects with { statusCode, error } for replies, and with a TypeError when there was no reply. */
const toApiError = (error: unknown) => {
  const { statusCode, error: details } = (error ?? {}) as { statusCode?: number; error?: { description?: string } };
  if (statusCode === 400 && details?.description)
    return new ApiError(400, "PAYMENT_LINK_REJECTED", `Razorpay did not accept this request: ${details.description}`);
  console.error("RAZORPAY_REQUEST_FAILED", statusCode ?? "NO_RESPONSE");
  return new ApiError(502, "PAYMENT_SERVICE_UNAVAILABLE", "Razorpay could not be reached. Try again in a minute.");
};

const send = async (request: Promise<unknown>): Promise<RemotePaymentLink> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("RAZORPAY_TIMEOUT")), REQUEST_TIMEOUT_MS);
  });
  try {
    return remoteLinkSchema.parse(await Promise.race([request, timeout]));
  } catch (error) {
    throw toApiError(error);
  } finally {
    clearTimeout(timer);
  }
};

export const razorpayGateway: PaymentLinkGateway = {
  create: async ({ referenceId, amountInPaise, studentName, expiresAt }) =>
    send(client().paymentLink.create({
      amount: amountInPaise,
      currency: "INR",
      accept_partial: false,
      reference_id: referenceId,
      description: "Registration fee",
      customer: { name: studentName },
      notify: { sms: false, email: false },
      reminder_enable: false,
      expire_by: Math.floor(expiresAt.getTime() / 1000),
    })),
  fetch: async (razorpayLinkId) => send(client().paymentLink.fetch(razorpayLinkId)),
  cancel: async (razorpayLinkId) => send(client().paymentLink.cancel(razorpayLinkId)),
};

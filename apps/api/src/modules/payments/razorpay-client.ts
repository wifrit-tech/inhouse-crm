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

type NewPaymentLink = { referenceId: string; amountInPaise: number; studentName: string; expiresAt: Date };
export type PaymentLinkGateway = {
  create: (input: NewPaymentLink) => Promise<RemotePaymentLink>;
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

const send = async <T>(request: Promise<unknown>, schema: z.ZodType<T>): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("RAZORPAY_TIMEOUT")), REQUEST_TIMEOUT_MS);
  });
  try {
    return schema.parse(await Promise.race([request, timeout]));
  } catch (error) {
    throw toApiError(error);
  } finally {
    clearTimeout(timer);
  }
};

export const paymentLinkRequest = ({ referenceId, amountInPaise, studentName, expiresAt }: NewPaymentLink) => ({
  amount: amountInPaise,
  currency: "INR",
  accept_partial: false,
  reference_id: referenceId,
  description: "Registration fee",
  customer: { name: studentName },
  notify: { sms: false, email: false },
  reminder_enable: false,
  expire_by: Math.floor(expiresAt.getTime() / 1000),
  // Only brings the student back. The portal ignores the result Razorpay adds to this address.
  callback_url: new URL("/student-portal?payment=return", env.FRONTEND_URL).href,
  callback_method: "get",
});

export const razorpayGateway: PaymentLinkGateway = {
  create: async (input) => send(client().paymentLink.create(paymentLinkRequest(input)), remoteLinkSchema),
  fetch: async (razorpayLinkId) => send(client().paymentLink.fetch(razorpayLinkId), remoteLinkSchema),
  cancel: async (razorpayLinkId) => send(client().paymentLink.cancel(razorpayLinkId), remoteLinkSchema),
};

/** Razorpay fills only the fields its payment method has, so each one may be missing. */
const optionalText = z.string().trim().min(1).nullish().catch(null);
export const remotePaymentSchema = z.object({
  method: optionalText,
  created_at: z.number().int().positive().nullish().catch(null),
  acquirer_data: z.object({ rrn: optionalText, bank_transaction_id: optionalText, upi_transaction_id: optionalText }).nullish().catch(null),
});

/** Payer contact and card details in Razorpay's reply are dropped here. */
export const razorpayPayments = {
  fetch: async (razorpayPaymentId: string) => send(client().payments.fetch(razorpayPaymentId), remotePaymentSchema),
};

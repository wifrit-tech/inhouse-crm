import { z } from "zod";
import { razorpayClient, sendToRazorpay } from "./razorpay-client.js";

/** Minutes the bank has to confirm. Razorpay returns money that is confirmed later, so it cannot arrive days afterwards. */
const CONFIRM_MINUTES = 12;

const optionalText = z.string().trim().min(1).nullish().catch(null);
const orderSchema = z.object({ id: z.string().min(1) });
const orderPaymentSchema = z.object({
  id: z.string().min(1),
  order_id: z.string().nullish(),
  status: z.string(),
  amount: z.coerce.number().int(),
  currency: z.string(),
  created_at: z.coerce.number().int(),
  error_description: optionalText,
  error_reason: optionalText,
});
/** Payer contact and card details in Razorpay's reply are dropped here. */
const orderPaymentsSchema = z.object({ items: z.array(orderPaymentSchema) });
export type OrderPayment = z.infer<typeof orderPaymentSchema>;

export type OrderGateway = {
  create: (input: { receipt: string; amountInPaise: number }) => Promise<{ id: string }>;
  payments: (razorpayOrderId: string) => Promise<OrderPayment[]>;
};

export const orderRequest = ({ receipt, amountInPaise }: { receipt: string; amountInPaise: number }) => ({
  amount: amountInPaise,
  currency: "INR",
  receipt,
  partial_payment: false,
  payment: {
    capture: "automatic" as const,
    capture_options: { automatic_expiry_period: CONFIRM_MINUTES, manual_expiry_period: CONFIRM_MINUTES, refund_speed: "normal" as const },
  },
});

export const razorpayOrders: OrderGateway = {
  create: async (input) => sendToRazorpay(razorpayClient().orders.create(orderRequest(input)), orderSchema),
  payments: async (razorpayOrderId) => (await sendToRazorpay(razorpayClient().orders.fetchPayments(razorpayOrderId), orderPaymentsSchema)).items,
};

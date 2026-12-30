import assert from "node:assert/strict";
import test from "node:test";
import { orderRequest } from "./razorpay-orders.js";

test("an order takes the whole amount once, and money the bank confirms too late goes back", () => {
  const request = orderRequest({ receipt: "attempt-1", amountInPaise: 12_345 });
  assert.deepEqual([request.amount, request.currency, request.receipt, request.partial_payment], [12_345, "INR", "attempt-1", false]);
  assert.equal(request.payment.capture, "automatic");
  // Razorpay accepts at least 12 minutes. The manual period must not be longer, or the money would wait there.
  assert.deepEqual(request.payment.capture_options, { automatic_expiry_period: 12, manual_expiry_period: 12, refund_speed: "normal" });
  assert.equal(JSON.stringify(request).includes("customer"), false, "nothing about the student is sent");
});

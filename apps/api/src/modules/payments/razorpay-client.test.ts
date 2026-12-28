import assert from "node:assert/strict";
import test from "node:test";
import { env } from "../../lib/tokens.js";
import { paymentLinkRequest } from "./razorpay-client.js";

test("a new payment link brings the student back to the portal without naming a result", () => {
  const request = paymentLinkRequest({ referenceId: "link-1", amountInPaise: 12_345, studentName: "Test Student", expiresAt: new Date("2026-12-31T00:00:00.500Z") });
  assert.equal(request.callback_url, `${new URL(env.FRONTEND_URL).origin}/student-portal?payment=return`);
  assert.equal(request.callback_method, "get");
  assert.deepEqual([request.amount, request.reference_id, request.expire_by], [12_345, "link-1", 1_798_675_200]);
  assert.deepEqual(request.customer, { name: "Test Student" }, "no phone or email is sent");
});

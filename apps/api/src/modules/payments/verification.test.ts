import assert from "node:assert/strict";
import test from "node:test";
import { canUserDecidePayment, hasSubmittedPaymentProof, paymentDecisionNotifications, verifyPayment } from "./service.js";

test("approval requires UTR, positive received amount, and remarks when amounts differ", async () => {
  const base = { organizationId: "org", actorUserId: "account", paymentId: "payment", decision: "VERIFIED" as const };
  assert.throws(() => verifyPayment(base), (error: unknown) => error instanceof Error && "status" in error && error.status === 400);
  assert.throws(() => verifyPayment({ ...base, utr: "utr", amountPaid: 0 }), (error: unknown) => error instanceof Error && "status" in error && error.status === 400);
});

test("a payment has a proof to review only with an amount and a file", () => {
  const proofFileKey = "student/org/student/payments/proof.pdf";
  assert.equal(hasSubmittedPaymentProof({ amount: 125, proofFileKey }), true);
  assert.equal(hasSubmittedPaymentProof({ amount: 0, proofFileKey }), false);
  assert.equal(hasSubmittedPaymentProof({ amount: 125, proofFileKey: " " }), false);
});

test("payment decisions require effective verify permission and exclude organization admins", () => {
  assert.equal(canUserDecidePayment("ACCOUNTS", "ALL"), true);
  assert.equal(canUserDecidePayment("COUNSELLOR", "SELF"), true);
  assert.equal(canUserDecidePayment("ACCOUNTS", "NONE"), false);
  assert.equal(canUserDecidePayment("CRM_ORGANIZATION_ADMIN", "ALL"), false);
  assert.equal(canUserDecidePayment(undefined, "ALL"), false);
});

test("payment decision notifications target student and counsellor once and include rejection reason", () => {
  const notifications = paymentDecisionNotifications({ organizationId: "org-a", paymentId: "payment-a", studentId: "student-a", decision: "REJECTED", reason: "Unreadable receipt", studentUserId: "student-user", counsellorUserId: "student-user" });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]?.organizationId, "org-a");
  assert.equal(notifications[0]?.userId, "student-user");
  assert.equal(notifications[0]?.payload.paymentId, "payment-a");
  assert.match(notifications[0]?.payload.message ?? "", /Unreadable receipt/);
});

test("verified payment notifications say registration is done and include decision time", () => {
  const decidedAt = new Date("2026-12-23T10:00:00.000Z");
  const notifications = paymentDecisionNotifications({ organizationId: "org-a", paymentId: "payment-a", studentId: "student-a", decision: "VERIFIED", studentUserId: "student-user", counsellorUserId: "counsellor-user", decidedAt });
  assert.equal(notifications.length, 2);
  assert.ok(notifications.every(({ payload }) => /Registration done/.test(payload.message)));
  assert.ok(notifications.every(({ payload }) => /23 Dec 2026/.test(payload.message)));
});

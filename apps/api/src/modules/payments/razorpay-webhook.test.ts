import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import express from "express";
import { createIntegrationWebhookRouter, isIntegrationWebhookCsrfExempt } from "../integrations/routes.js";
import { envSchema } from "../../lib/tokens.js";
import type { RazorpayWebhookOptions } from "./razorpay-webhook.js";

const secret = "test-webhook-secret";
const sign = (body: string, key = secret) => createHmac("sha256", key).update(body).digest("hex");
const eventBody = (event: string, id = "plink_a") => JSON.stringify({ event, payload: { payment_link: { entity: { id } } } });

const withWebhook = async (
  options: RazorpayWebhookOptions,
  run: (post: (body: string, signature?: string) => Promise<number>) => Promise<void>,
  razorpayWebhookSecret = secret,
) => {
  const app = express();
  app.use("/api/webhooks", createIntegrationWebhookRouter({ razorpayWebhookSecret, razorpay: { logCode: () => undefined, ...options } }));
  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run(async (body, signature) => (await fetch(`http://127.0.0.1:${address.port}/api/webhooks/razorpay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(signature ? { "X-Razorpay-Signature": signature } : {}) },
      body,
    })).status);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
};

test("only a valid signature over the exact raw body reaches the payment link", async () => {
  const synced: string[] = [];
  const options: RazorpayWebhookOptions = {
    findLink: async () => ({ organizationId: "org-a", linkId: "link-a" }),
    syncLink: async (organizationId, linkId) => { synced.push(`${organizationId}:${linkId}`); },
  };
  await withWebhook(options, async (post) => {
    const body = eventBody("payment_link.paid");
    assert.equal(await post(body), 401, "missing signature");
    assert.equal(await post(body, sign(body, "another-secret")), 401, "wrong secret");
    assert.equal(await post(body, "short"), 401, "malformed signature");
    assert.equal(await post(`${body} `, sign(body)), 401, "changed body");
    assert.deepEqual(synced, []);
    assert.equal(await post(body, sign(body)), 200);
    assert.deepEqual(synced, ["org-a:link-a"]);
  });
  // Without a configured secret nothing can be verified, so everything is refused.
  await withWebhook(options, async (post) => {
    const body = eventBody("payment_link.paid");
    assert.equal(await post(body, sign(body)), 401);
    assert.equal(await post(body, sign(body, " ")), 401);
  }, "");
});

test("other events and unknown links are acknowledged, bad payloads are refused, and failures are retried", async () => {
  let syncs = 0;
  let known = false;
  await withWebhook({
    findLink: async () => (known ? { organizationId: "org-a", linkId: "link-a" } : null),
    syncLink: async () => { syncs += 1; throw new Error("database unavailable"); },
  }, async (post) => {
    for (const event of ["payment.failed", "payment.captured", "order.paid"]) {
      const body = JSON.stringify({ event, payload: {} });
      assert.equal(await post(body, sign(body)), 200, event);
    }
    const body = eventBody("payment_link.paid");
    assert.equal(await post(body, sign(body)), 200, "unknown link");
    for (const bad of ["not json", "{}", JSON.stringify({ event: "payment_link.paid", payload: {} })])
      assert.equal(await post(bad, sign(bad)), 400, bad);
    assert.equal(syncs, 0);
    known = true;
    assert.equal(await post(body, sign(body)), 503);
  });
});

test("payment events are matched by their order, and a failed check is sent again", async () => {
  const synced: string[] = [];
  let broken = false;
  await withWebhook({
    findOrder: async (id) => (id === "order_a" ? "org-a" : null),
    syncOrder: async (organizationId, orderId) => { if (broken) throw new Error("Razorpay unavailable"); synced.push(`${organizationId}:${orderId}`); },
  }, async (post) => {
    const send = (event: string, order_id: string | null) => {
      const body = JSON.stringify({ event, payload: { payment: { entity: { id: "pay_a", order_id, status: "captured" } } } });
      return post(body, sign(body));
    };
    for (const event of ["payment.failed", "payment.authorized", "payment.captured", "order.paid"]) assert.equal(await send(event, "order_a"), 200, event);
    assert.equal(synced.length, 4);
    assert.equal(await send("payment.captured", "order_of_something_else"), 200);
    assert.equal(await send("payment.captured", null), 200);
    assert.equal(await post(JSON.stringify({ event: "payment.captured" }), "bad"), 401);
    assert.equal(synced.length, 4);
    broken = true;
    assert.equal(await send("payment.captured", "order_a"), 503);
  });
});

test("only the exact webhook path and method skip the CSRF check", () => {
  assert.equal(isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/razorpay"), true);
  assert.equal(isIntegrationWebhookCsrfExempt("GET", "/api/webhooks/razorpay"), false);
  assert.equal(isIntegrationWebhookCsrfExempt("POST", "/api/webhooks/razorpay/extra"), false);
});

test("Razorpay settings are all or nothing, and live keys need production", () => {
  const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("RAZORPAY_")));
  const settings = { RAZORPAY_KEY_ID: "rzp_test_a", RAZORPAY_KEY_SECRET: "b", RAZORPAY_WEBHOOK_SECRET: "c" };
  assert.equal(envSchema.safeParse(base).success, true);
  assert.equal(envSchema.safeParse({ ...base, ...settings }).success, true);
  assert.equal(envSchema.safeParse({ ...base, ...settings, RAZORPAY_KEY_ID: "" }).success, false);
  const live = { ...base, ...settings, RAZORPAY_KEY_ID: "rzp_live_a" };
  assert.equal(envSchema.safeParse({ ...live, NODE_ENV: "development" }).success, false);
  assert.equal(envSchema.safeParse({ ...live, NODE_ENV: "production" }).success, true);
});

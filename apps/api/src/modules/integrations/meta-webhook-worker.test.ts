import assert from "node:assert/strict";
import test from "node:test";
import { verifyMetaWebhookSignature } from "./meta-webhook.js";

const simulatorUrl = new URL("../../../scripts/simulate-meta-lead.ts", import.meta.url);
const {
  assertMetaSimulationAllowed,
  buildSignedMetaLead,
  fakeMetaGraphClient,
  safeSimulationErrorCode,
  formatSimulationDebugFailure,
} = await import(simulatorUrl.href);

test("Meta lead simulator creates a signed local leadgen payload and fake graph data", async () => {
  const secret = "meta-simulator-test-secret-with-at-least-32-characters";
  const { payload, signature } = buildSignedMetaLead(secret, "sim-test-lead");
  assert.equal(
    verifyMetaWebhookSignature(Buffer.from(payload), signature, secret),
    true,
  );
  assert.equal(
    verifyMetaWebhookSignature(Buffer.from(payload), signature, "wrong-secret"),
    false,
  );
  const decoded = JSON.parse(payload);
  assert.equal(decoded.entry[0].changes[0].value.page_id, "1475186149012057");
  assert.equal(decoded.entry[0].changes[0].value.leadgen_id, "sim-test-lead");

  const lead = await fakeMetaGraphClient.fetchLead("unused-token", "sim-test-lead");
  const fields = lead.field_data as Array<{ name: string; values?: unknown[] }>;
  const simulatedPhone = fields.find(({ name }) => name === "phone_number")?.values?.[0];
  assert.equal(typeof simulatedPhone, "string");
  assert.match(String(simulatedPhone), /^\+919\d{9}$/);
  assert.deepEqual(
    fields.filter(({ name }) => name !== "phone_number").map(({ name, values }) => [name, values?.[0]]),
    [
      ["full_name", "Meta Simulator Lead"],
      ["email", "meta-simulator@example.test"],
      ["course", "Simulator Course"],
    ],
  );
});

test("Meta lead simulator refuses production", () => {
  assert.throws(
    () => assertMetaSimulationAllowed("production"),
    /META_LEAD_SIMULATION_DISABLED_IN_PRODUCTION/,
  );
  assert.doesNotThrow(() => assertMetaSimulationAllowed("development"));
});

test("Meta simulator diagnostics expose only safe error classes and codes", () => {
  const privateMessage = "sensitive payload with token and contact details";
  const prismaError = Object.assign(new Error(privateMessage), { code: "P2025" });
  assert.equal(safeSimulationErrorCode(prismaError), "PRISMA_P2025");
  assert.equal(
    safeSimulationErrorCode(Object.assign(new Error(privateMessage), { name: "TypeError" })),
    "TYPE_ERROR",
  );
  assert.equal(safeSimulationErrorCode(new Error("query without organization context")), "TENANT_CONTEXT");
  const diagnostic = formatSimulationDebugFailure(
    "LEAD_INGESTION",
    safeSimulationErrorCode(new Error(privateMessage)),
  );
  assert.equal(diagnostic, "Meta lead simulation failed at LEAD_INGESTION (ERROR).");
  assert.equal(diagnostic.includes(privateMessage), false);
});

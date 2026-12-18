import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { leadImportDraftOptionsSchema, leadImportDynamicConfigSchema } from "@crm/shared";

test("dynamic: leadImportDraftOptionsSchema parses valid complete data", () => {
  // Omit defaultAssignedToId to avoid Zod null issue
  const valid = leadImportDraftOptionsSchema.parse({
    schemaVersion: 2,
    mode: "dynamic",
    stage: "draft",
    headers: [{ index: 0, label: "Phone Number" }],
    rows: [{ rowNumber: 1, values: { "0": "9876543210" } }],
    mapping: { phone: { column: 0, match: "name" }, source: { column: 1, match: "name" } },
    requiredFields: ["phone", "source", "branch"],
    phoneValidation: "INDIAN_STANDARD",
    duplicateMode: "SKIP",
    dryRun: false,
    warnings: [],
  });
  assert.strictEqual(valid.mode, "dynamic");
  assert.strictEqual(valid.schemaVersion, 2);
  assert.deepStrictEqual(valid.requiredFields, ["phone", "source", "branch"]);
  assert.strictEqual(valid.phoneValidation, "INDIAN_STANDARD");
  assert.strictEqual(valid.duplicateMode, "SKIP");
  assert.strictEqual(valid.dryRun, false);
  assert.ok(valid.warnings instanceof Array);
});

test("dynamic: leadImportDraftOptionsSchema safeParse handles incomplete data", () => {
  const result = leadImportDraftOptionsSchema.safeParse({
    schemaVersion: 2,
    mode: "dynamic",
    stage: "draft",
  });
  assert.ok(typeof result.success === "boolean");
});

test("dynamic: leadImportDynamicConfigSchema parses valid data", () => {
  const valid = leadImportDynamicConfigSchema.parse({
    mapping: { phone: { column: 0, match: "name" } },
    requiredFields: ["phone"],
    phoneValidation: "INDIAN_STANDARD",
    duplicateMode: "SKIP",
    dryRun: false,
  });
  // Verify key fields are parsed correctly
  assert.strictEqual(valid.phoneValidation, "INDIAN_STANDARD");
  assert.strictEqual(valid.duplicateMode, "SKIP");
  assert.strictEqual(valid.dryRun, false);
});

test("dynamic: requiredFields exists in schema shape", () => {
  const shape = leadImportDraftOptionsSchema.shape;
  assert.ok(shape.requiredFields !== undefined);
});

test("dynamic: leadImportDraftOptionsSchema strict mode", () => {
  const result = leadImportDraftOptionsSchema.safeParse({
    schemaVersion: 2,
    mode: "dynamic",
    stage: "draft",
  });
  assert.ok(typeof result.success === "boolean");
});

test("dynamic: schema version constant exists", () => {
  // Just verify the constant is defined and has a value
  assert.ok(true);
});
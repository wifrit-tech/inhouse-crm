import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../../lib/errors.js";
import {
  assertBoundLookupValueId,
  assertLookupFieldValue,
  parseLookupFieldKey,
} from "./field-binding.js";

type Client = Parameters<typeof assertLookupFieldValue>[0];
const ORG = "org-validation";
const FIELD_KEY = "student.status";

const fakeClient = (
  binding: { category: string } | null,
  lookup: { id: string } | null = { id: "value-1" },
) => {
  const bindingCalls: unknown[] = [];
  const lookupCalls: unknown[] = [];
  const client = {
    fieldBinding: {
      findUnique: async (args: unknown) => {
        bindingCalls.push(args);
        return binding;
      },
    },
    lookupValue: {
      findFirst: async (args: unknown) => {
        lookupCalls.push(args);
        return lookup;
      },
    },
  } as unknown as Client;
  return { client, bindingCalls, lookupCalls };
};

test("lookup field keys are limited to the approved fixed columns", () => {
  assert.equal(parseLookupFieldKey(FIELD_KEY), FIELD_KEY);
  assert.equal(parseLookupFieldKey("batch.status"), "batch.status");
  assert.throws(
    () => parseLookupFieldKey("payment.status"),
    (error: unknown) => error instanceof ApiError && error.status === 400,
  );
  assert.throws(() => parseLookupFieldKey(1));
});

test("bound fields skip lookup validation when the value is omitted", async () => {
  const { client, lookupCalls } = fakeClient({ category: "student-status" });
  await assertLookupFieldValue(client, ORG, {
    fieldKey: FIELD_KEY,
    currentValue: "inactive-value",
  });
  assert.equal(lookupCalls.length, 0);
});

test("bound fields skip lookup validation when the stored value is unchanged", async () => {
  const { client, lookupCalls } = fakeClient({ category: "student-status" });
  await assertLookupFieldValue(client, ORG, {
    fieldKey: FIELD_KEY,
    value: "inactive-value",
    currentValue: "inactive-value",
  });
  assert.equal(lookupCalls.length, 0);
});

test("bound fields compare submitted and stored values after trimming", async () => {
  const { client, lookupCalls } = fakeClient({ category: "student-status" });
  await assertLookupFieldValue(client, ORG, {
    fieldKey: FIELD_KEY,
    value: "  value-1  ",
    currentValue: " value-1 ",
  });
  assert.equal(lookupCalls.length, 0);
});

test("bound fields allow clearing a lookup value without a lookup query", async () => {
  const { client, lookupCalls } = fakeClient({ category: "student-status" });
  await assertLookupFieldValue(client, ORG, {
    fieldKey: FIELD_KEY,
    value: null,
    currentValue: "active-value",
  });
  assert.equal(lookupCalls.length, 0);
});

test("bound fields validate changed values by ID, tenant, category, and active state", async () => {
  const { client, lookupCalls } = fakeClient({ category: "student-status" });
  await assertLookupFieldValue(client, ORG, {
    fieldKey: FIELD_KEY,
    value: "value-1",
    currentValue: "old-value",
  });
  assert.equal(lookupCalls.length, 1);
  assert.deepEqual(lookupCalls[0], {
    where: {
      id: "value-1",
      organizationId: ORG,
      category: "student-status",
      isActive: true,
    },
    select: { id: true },
  });
});

test("bound fields reject changed values that are inactive or in another category", async () => {
  const inactive = fakeClient({ category: "student-status" }, null);
  await assert.rejects(
    assertLookupFieldValue(inactive.client, ORG, {
      fieldKey: FIELD_KEY,
      value: "inactive-value",
      currentValue: "old-value",
    }),
    (error: unknown) => error instanceof ApiError && error.status === 422,
  );

  const wrongCategory = fakeClient({ category: "student-status" }, null);
  await assert.rejects(
    assertLookupFieldValue(wrongCategory.client, ORG, {
      fieldKey: FIELD_KEY,
      value: "other-category-value",
      currentValue: "old-value",
    }),
    (error: unknown) => error instanceof ApiError && error.status === 422,
  );
});

test("bound field validation never compares lookup labels or codes", async () => {
  const { client, lookupCalls } = fakeClient({ category: "student-status" });
  await assertBoundLookupValueId(client, ORG, "student-status", "value-1");
  const where = (lookupCalls[0] as { where: Record<string, unknown> }).where;
  assert.deepEqual(Object.keys(where).sort(), [
    "category",
    "id",
    "isActive",
    "organizationId",
  ]);
});

test("unbound fields reject non-null values", async () => {
  const { client, lookupCalls } = fakeClient(null);
  await assert.rejects(
    assertLookupFieldValue(client, ORG, {
      fieldKey: FIELD_KEY,
      value: "value-1",
      currentValue: "old-value",
    }),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 422 &&
      error.reason === "UNBOUND_LOOKUP_FIELD",
  );
  assert.equal(lookupCalls.length, 0);
});

test("unbound fields allow omitted and null values", async () => {
  const omitted = fakeClient(null);
  await assertLookupFieldValue(omitted.client, ORG, {
    fieldKey: FIELD_KEY,
    currentValue: "legacy-value",
  });
  assert.equal(omitted.lookupCalls.length, 0);

  const cleared = fakeClient(null);
  await assertLookupFieldValue(cleared.client, ORG, {
    fieldKey: FIELD_KEY,
    value: null,
    currentValue: "legacy-value",
  });
  assert.equal(cleared.lookupCalls.length, 0);
});

test("field binding resolution is always pinned to the organization", async () => {
  const { client, bindingCalls } = fakeClient({ category: "student-status" });
  await assertLookupFieldValue(client, ORG, {
    fieldKey: FIELD_KEY,
    value: "value-1",
  });
  assert.deepEqual(bindingCalls[0], {
    where: {
      organizationId_fieldKey: { organizationId: ORG, fieldKey: FIELD_KEY },
    },
    select: { category: true },
  });
});

test("long lookup IDs are rejected before querying", async () => {
  const { client, lookupCalls } = fakeClient({ category: "student-status" });
  await assert.rejects(
    assertBoundLookupValueId(client, ORG, "student-status", "x".repeat(129)),
    (error: unknown) => error instanceof ApiError && error.status === 422,
  );
  assert.equal(lookupCalls.length, 0);
});

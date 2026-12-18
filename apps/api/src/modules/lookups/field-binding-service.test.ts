import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteFieldBindingInTx,
  upsertFieldBindingInTx,
} from "./field-binding-service.js";

type Tx = Parameters<typeof upsertFieldBindingInTx>[0];
const ORG = "org-service";
const CONTEXT = { actorUserId: "actor-1", ipAddress: "127.0.0.1" };
const record = (fieldKey: string, category: string) => ({
  fieldKey,
  category,
  createdAt: new Date("2026-12-15T00:00:00.000Z"),
  updatedAt: new Date("2026-12-15T00:00:00.000Z"),
});

const fakeTx = (options: {
  existing?: ReturnType<typeof record> | null;
  count?: number;
  tableExists?: boolean;
  columnExists?: boolean;
} = {}) => {
  const existing = options.existing ?? null;
  const rawCalls: unknown[] = [];
  const audits: Array<Record<string, unknown>> = [];
  let deleted = 0;
  const tx = {
    fieldBinding: {
      findUnique: async () => existing,
      upsert: async (args: {
        where: {
          organizationId_fieldKey: { fieldKey: string };
        };
        create: { category: string };
        update: { category: string };
      }) =>
        record(
          args.where.organizationId_fieldKey.fieldKey,
          args.update.category ?? args.create.category,
        ),
      delete: async () => {
        deleted += 1;
        return existing;
      },
    },
    auditLog: {
      create: async (args: Record<string, unknown>) => {
        audits.push(args);
        return args;
      },
    },
    $queryRaw: async (sql: unknown) => {
      rawCalls.push(sql);
      const text = String((sql as { text?: unknown }).text ?? "");
      if (text.includes("information_schema"))
        return [
          {
            tableExists: options.tableExists ?? true,
            columnExists: options.columnExists ?? true,
          },
        ];
      return [{ count: options.count ?? 0 }];
    },
  } as unknown as Tx;
  const sqlValues = (sql: unknown) =>
    ((sql as { values?: unknown[] }).values ?? []) as unknown[];
  return {
    tx,
    rawCalls,
    audits,
    sqlValues,
    get deleted() {
      return deleted;
    },
  };
};

test("a new field binding is created, audited, and does not count mismatches", async () => {
  const fake = fakeTx();
  const result = await upsertFieldBindingInTx(
    fake.tx,
    ORG,
    "student.status",
    "student-status",
    CONTEXT,
  );
  assert.equal(result.categoryChanged, false);
  assert.equal(result.mismatchedCount, 0);
  assert.equal(fake.rawCalls.length, 0);
  assert.equal(fake.audits.length, 1);
  assert.equal((fake.audits[0].data as Record<string, unknown>).action, "field_binding.created");
  assert.equal((fake.audits[0].data as Record<string, unknown>).recordType, "FieldBinding");
});

test("changing a category never blocks and reports the mismatch count", async () => {
  const fake = fakeTx({
    existing: record("student.status", "old-category"),
    count: 7,
  });
  const result = await upsertFieldBindingInTx(
    fake.tx,
    ORG,
    "student.status",
    "new-category",
    CONTEXT,
  );
  assert.equal(result.categoryChanged, true);
  assert.equal(result.mismatchedCount, 7);
  assert.equal(fake.rawCalls.length, 2);
  assert.equal((fake.audits[0].data as Record<string, unknown>).action, "field_binding.updated");
});

test("the mismatch query uses the field's table and column plus org and category", async () => {
  const fake = fakeTx({
    existing: record("student.status", "old-category"),
    count: 3,
  });
  await upsertFieldBindingInTx(
    fake.tx,
    ORG,
    "student.status",
    "new-category",
    CONTEXT,
  );
  const text = String((fake.rawCalls[1] as { text?: unknown }).text ?? "");
  const values = fake.sqlValues(fake.rawCalls[1]);
  assert.ok(text.includes('"Student"'), text);
  assert.ok(text.includes('"statusId"'), text);
  assert.ok(values.includes(ORG));
  assert.ok(values.includes("new-category"));
  assert.ok(!values.includes("old-category"));
});

test("mismatch counting skips tables that are not present", async () => {
  const fake = fakeTx({
    existing: record("student.status", "old-category"),
    tableExists: false,
    count: 9,
  });
  const result = await upsertFieldBindingInTx(
    fake.tx,
    ORG,
    "student.status",
    "new-category",
    CONTEXT,
  );
  assert.equal(result.mismatchedCount, 0);
  assert.equal(fake.rawCalls.length, 1);
});

test("mismatch counting skips columns that are not present", async () => {
  const fake = fakeTx({
    existing: record("student.status", "old-category"),
    columnExists: false,
    count: 9,
  });
  const result = await upsertFieldBindingInTx(
    fake.tx,
    ORG,
    "student.status",
    "new-category",
    CONTEXT,
  );
  assert.equal(result.mismatchedCount, 0);
  assert.equal(fake.rawCalls.length, 1);
});

test("re-saving the same category does not count mismatches", async () => {
  const fake = fakeTx({ existing: record("batch.status", "batch-status") });
  const result = await upsertFieldBindingInTx(
    fake.tx,
    ORG,
    "batch.status",
    "batch-status",
    CONTEXT,
  );
  assert.equal(result.categoryChanged, false);
  assert.equal(result.mismatchedCount, 0);
  assert.equal(fake.rawCalls.length, 0);
});

test("field binding audits capture the tenant, actor, and metadata", async () => {
  const fake = fakeTx();
  await upsertFieldBindingInTx(
    fake.tx,
    ORG,
    "batch.status",
    "batch-status",
    CONTEXT,
  );
  const data = fake.audits[0].data as Record<string, unknown>;
  assert.equal(data.organizationId, ORG);
  assert.equal(data.actorUserId, CONTEXT.actorUserId);
  assert.equal(data.ipAddress, CONTEXT.ipAddress);
  assert.deepEqual(data.metadata, {
    fieldKey: "batch.status",
    category: "batch-status",
  });
});

test("deleting a field binding removes and audits the tenant row", async () => {
  const fake = fakeTx({ existing: record("batch.status", "batch-status") });
  const result = await deleteFieldBindingInTx(
    fake.tx,
    ORG,
    "batch.status",
    CONTEXT,
  );
  assert.equal(result?.fieldKey, "batch.status");
  assert.equal(fake.deleted, 1);
  assert.equal((fake.audits[0].data as Record<string, unknown>).action, "field_binding.deleted");
});

test("deleting a missing field binding is a no-op", async () => {
  const fake = fakeTx();
  const result = await deleteFieldBindingInTx(
    fake.tx,
    ORG,
    "batch.status",
    CONTEXT,
  );
  assert.equal(result, null);
  assert.equal(fake.deleted, 0);
  assert.equal(fake.audits.length, 0);
});

test("unsupported field keys never reach the database", async () => {
  const fake = fakeTx();
  await assert.rejects(
    upsertFieldBindingInTx(
      fake.tx,
      ORG,
      "payment.status",
      "payment-status",
      CONTEXT,
    ),
  );
  assert.equal(fake.rawCalls.length, 0);
  assert.equal(fake.audits.length, 0);
});

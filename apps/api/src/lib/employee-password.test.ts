import assert from "node:assert/strict";
import test from "node:test";

// This file runs in its own process, so it can check a server without the key.
process.env.EMPLOYEE_PASSWORD_KEY = "";
const { canViewPasswords, decryptEmployeePassword, encryptEmployeePassword, saveEmployeePassword } = await import("./employee-password.js");
const { envSchema } = await import("./tokens.js");

test("without a key the API starts, nothing is saved and an older copy is removed", async () => {
  assert.equal(canViewPasswords, false);
  assert.equal(encryptEmployeePassword("user-a", "Secret#1"), null);
  assert.equal(decryptEmployeePassword("user-a", "a.b.c"), null);
  const calls: string[] = [];
  const tx = {
    user: { findFirst: async () => ({ id: "user-a" }) },
    employeePassword: { upsert: async () => calls.push("upsert"), deleteMany: async () => calls.push("delete") },
  };
  await saveEmployeePassword(tx as never, "org-a", "user-a", "Secret#1");
  assert.deepEqual(calls, ["delete"]);
});

test("the key must have at least 32 characters when it is set", () => {
  const parse = (value?: string) => envSchema.safeParse({ ...process.env, EMPLOYEE_PASSWORD_KEY: value });
  assert.equal(parse(undefined).success, true);
  assert.equal(parse("").success, true);
  assert.equal(parse("x".repeat(31)).success, false);
  assert.equal(parse("x".repeat(32)).success, true);
});

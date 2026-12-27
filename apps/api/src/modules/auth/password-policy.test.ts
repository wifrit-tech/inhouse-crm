import assert from "node:assert/strict";
import test from "node:test";
import { loginSchema, PASSWORD_MIN_LENGTH, passwordPolicyError, passwordSchema, tokenPasswordSchema } from "@crm/shared";

test("a new password needs 6 characters and every character type", () => {
  assert.equal(PASSWORD_MIN_LENGTH, 6);
  for (const password of ["Abc1#x", "Temporary#Pass1", `Aa1#${"x".repeat(68)}`]) assert.equal(passwordPolicyError(password), "", password);
  for (const password of ["Ab1#x", "abc1#x", "ABC1#X", "Abcd#x", "Abc1xx", "", `Aa1#${"x".repeat(69)}`, `Aa1#${"é".repeat(35)}`]) {
    assert.notEqual(passwordPolicyError(password), "", password);
    assert.equal(passwordSchema.safeParse(password).success, false, password);
  }
});

test("invitations and resets use the same rule and need matching passwords", () => {
  const token = "t".repeat(32);
  assert.equal(tokenPasswordSchema.safeParse({ token, password: "Abc1#x", confirmPassword: "Abc1#x" }).success, true);
  assert.equal(tokenPasswordSchema.safeParse({ token, password: "Abc1#x", confirmPassword: "Abc1#y" }).success, false);
  assert.equal(tokenPasswordSchema.safeParse({ token, password: "Ab1#x", confirmPassword: "Ab1#x" }).success, false);
});

test("sign-in does not apply the rule, so older passwords keep working", () => {
  assert.equal(loginSchema.safeParse({ email: "a@test.invalid", password: "old" }).success, true);
});

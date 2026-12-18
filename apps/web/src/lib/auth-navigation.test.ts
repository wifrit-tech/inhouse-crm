import assert from "node:assert/strict";
import test from "node:test";
import { existingSessionDestination, loginDestination } from "./auth-navigation.js";

test("Admission employees land in the Admission portal after login and on existing sessions", () => {
  assert.equal(loginDestination({ role: "admission" }, "/dashboard/students"), "/admission");
  assert.equal(existingSessionDestination("ADMISSION"), "/admission");
});

test("student login destinations stay unchanged", () => {
  assert.equal(loginDestination({ studentPortal: true }), "/student/portal");
  assert.equal(loginDestination({ studentPortal: true, mustChangePassword: true }), "/student/change-password");
});

test("other employee destinations keep the safe return path and dashboard default", () => {
  assert.equal(loginDestination({ role: "counsellor" }, "/dashboard/leads"), "/dashboard/leads");
  assert.equal(loginDestination({ role: "sales_representative" }, "//outside.test"), "/dashboard");
  assert.equal(existingSessionDestination("COUNSELLOR"), "/dashboard");
});

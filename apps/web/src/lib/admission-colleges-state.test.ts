import assert from "node:assert/strict";
import test from "node:test";
import { admissionCollegesViewState } from "./admission-colleges-state.js";

test("a successful empty college response displays an empty state, not an error", () => {
  assert.equal(admissionCollegesViewState([], false, ""), "empty");
});

test("a failed college request remains an error state", () => {
  assert.equal(admissionCollegesViewState([], false, "Forbidden"), "error");
});

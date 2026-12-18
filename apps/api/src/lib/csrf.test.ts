import assert from "node:assert/strict";
import test from "node:test";
import { csrfTokensMatch, newCsrfToken } from "./csrf.js";

test("CSRF tokens match only when the cookie and header have the same value", () => {
  const token = newCsrfToken();
  assert.equal(csrfTokensMatch(token, token), true);
  assert.equal(csrfTokensMatch(token, newCsrfToken()), false);
  assert.equal(csrfTokensMatch(token, undefined), false);
  assert.equal(csrfTokensMatch(undefined, token), false);
});

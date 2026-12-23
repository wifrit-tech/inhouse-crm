import assert from "node:assert/strict";
import test from "node:test";
process.env.DATABASE_URL ??=
  "postgresql://crm_app:test@127.0.0.1:5432/crm_permissions_test";
process.env.JWT_ACCESS_SECRET ??=
  "test-access-secret-with-at-least-32-characters";
process.env.JWT_REFRESH_SECRET ??=
  "test-refresh-secret-with-at-least-32-characters";
process.env.MFA_CHALLENGE_SECRET ??= "test-mfa-challenge-secret-32-characters";
process.env.MFA_ENCRYPTION_KEY ??= "test-mfa-encryption-secret-32-characters";
process.env.WEB_ORIGIN ??= "http://localhost:3000";
process.env.NODE_ENV = "test";
const {
  newTotpSecret,
  totpAt,
  verifyTotp,
  encryptSecret,
  decryptSecret,
  recoveryCode,
  recoveryHash,
} = await import("./mfa.js");
test("TOTP matches the RFC 6238 SHA-1 vector", () => {
  assert.equal(totpAt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59_000), "287082");
});
test("generated TOTP secrets verify current codes", () => {
  const secret = newTotpSecret();
  assert.equal(verifyTotp(secret, totpAt(secret)), true);
});
test("MFA secret encryption round trips and recovery hashes normalize separators", () => {
  const secret = newTotpSecret();
  assert.equal(decryptSecret(encryptSecret(secret)), secret);
  const code = recoveryCode();
  assert.equal(recoveryHash(code), recoveryHash(code.replace(/-/g, "")));
});

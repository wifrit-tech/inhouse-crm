import assert from "node:assert/strict";
import test from "node:test";
import { youTuberCreateSchema, youTuberPasswordSchema, youTuberProfileSchema } from "./schema.js";

const valid = { name: "Sample Creator", email: "Creator@Example.test", phone: "9000000901", stateId: "state-1" };

test("a YouTuber needs a name, email, phone and state", () => {
  for (const field of ["name", "email", "phone", "stateId"])
    assert.equal(youTuberCreateSchema.safeParse({ ...valid, [field]: "" }).success, false, field);
  assert.equal(youTuberCreateSchema.parse(valid).email, "creator@example.test");
});

test("Indian mobile numbers are saved as ten digits", () => {
  for (const phone of ["9000000901", "+91 90000 00901", "09000000901", "919000000901"])
    assert.equal(youTuberCreateSchema.parse({ ...valid, phone }).phone, "9000000901", phone);
  // A number that itself starts with 91 keeps its first digits.
  assert.equal(youTuberCreateSchema.parse({ ...valid, phone: "9190000009" }).phone, "9190000009");
  for (const phone of ["12345", "5000000901", "90000009011"])
    assert.equal(youTuberCreateSchema.safeParse({ ...valid, phone }).success, false, phone);
});

test("the organization, role and user cannot be sent by the client", () => {
  for (const extra of [{ organizationId: "other" }, { role: "CRM_ORGANIZATION_ADMIN" }, { userId: "someone" }])
    assert.equal(youTuberCreateSchema.safeParse({ ...valid, ...extra }).success, false);
});

test("a YouTuber cannot change protected fields or set a weak password", () => {
  assert.equal(youTuberProfileSchema.safeParse(valid).success, true);
  for (const extra of [{ organizationId: "other" }, { userId: "someone" }, { photoFileKey: "x" }, { isActive: true }])
    assert.equal(youTuberProfileSchema.safeParse({ ...valid, ...extra }).success, false);
  assert.equal(youTuberPasswordSchema.safeParse({ currentPassword: "x", newPassword: "weak" }).success, false);
  assert.equal(youTuberPasswordSchema.safeParse({ currentPassword: "", newPassword: "Str0ng!pass" }).success, false);
});

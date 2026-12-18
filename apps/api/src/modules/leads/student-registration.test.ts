import assert from "node:assert/strict";
import test from "node:test";
import { canRegisterInternalLeadStudent } from "./import-service.js";

const assignedCounsellor = {
  role: "COUNSELLOR",
  assignedToId: "counsellor-a",
  actorId: "counsellor-a",
};

test("Internal CRM registration requires the assigned counsellor", () => {
  assert.equal(canRegisterInternalLeadStudent(assignedCounsellor), true);
  assert.equal(
    canRegisterInternalLeadStudent({ ...assignedCounsellor, role: "CRM_ORGANIZATION_ADMIN" }),
    false,
  );
  assert.equal(
    canRegisterInternalLeadStudent({ ...assignedCounsellor, actorId: "counsellor-b" }),
    false,
  );
});

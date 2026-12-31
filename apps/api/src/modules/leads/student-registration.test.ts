import assert from "node:assert/strict";
import test from "node:test";
import { canRegisterInternalLeadStudent } from "./import-service.js";

const assignedCounsellor = {
  role: "COUNSELLOR",
  assignedToId: "counsellor-a",
  actorId: "counsellor-a",
};

test("Internal CRM registration requires the assigned counsellor or the Organization Admin", () => {
  assert.equal(canRegisterInternalLeadStudent(assignedCounsellor), true);
  for (const assignedToId of ["counsellor-a", null])
    assert.equal(
      canRegisterInternalLeadStudent({ role: "CRM_ORGANIZATION_ADMIN", assignedToId, actorId: "admin" }),
      true,
    );
  for (const role of ["ACCOUNTS", "ADMISSION", "SALES_MANAGER", "STUDENT", undefined])
    assert.equal(canRegisterInternalLeadStudent({ ...assignedCounsellor, role }), false, role);
  assert.equal(
    canRegisterInternalLeadStudent({ ...assignedCounsellor, actorId: "counsellor-b" }),
    false,
  );
});

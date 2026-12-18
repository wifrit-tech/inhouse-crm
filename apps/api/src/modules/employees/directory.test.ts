import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEmployeeDirectoryWhere,
  buildAdmissionAssigneeWhere,
  employeeDirectoryQuerySchema,
  employeeDirectorySelect,
} from "./service.js";

test("query input cannot override tenant scope and response selection excludes secrets", () => {
  const filters = employeeDirectoryQuerySchema.parse({
    page: "2",
    limit: "10",
    search: " alex@example.test ",
    role: "SALES_REPRESENTATIVE",
    status: "ACTIVE",
  });
  const where = buildEmployeeDirectoryWhere("org-a", filters);

  assert.equal(where.organizationId, "org-a");
  assert.equal(employeeDirectoryQuerySchema.safeParse({ organizationId: "org-b" }).success, false);
  assert.equal("passwordHash" in employeeDirectorySelect, false);
  assert.equal("refreshTokens" in employeeDirectorySelect, false);
  assert.equal("authTokens" in employeeDirectorySelect, false);
  assert.deepEqual(employeeDirectorySelect.customRole, {
    select: { id: true, name: true, code: true },
  });
  assert.equal(filters.page, 2);
  assert.equal(filters.limit, 10);
});

test("Admission assignment choices are limited to active Admission staff in the authenticated organization", () => {
  assert.deepEqual(buildAdmissionAssigneeWhere("org-a"), {
    organizationId: "org-a",
    role: "ADMISSION",
    status: "ACTIVE",
    studentProfile: { is: null },
  });
});

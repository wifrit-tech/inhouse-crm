import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "../../lib/errors.js";
import {
  assertNoAgentStudentDuplicates,
  agentStudentCreateSchema,
  agentStudentReferenceWhere,
  agentStudentSnapshots,
  buildAgentStudentWhere,
  buildAgentStudentDetailWhere,
  getAgentStudentAssigneeState,
  findAgentStudentIdentityMatches,
  isAgentStudentReadAllowed,
  requireAgentStudentCreateAccess,
  requireAgentStudentManageAccess,
  requireAgentStudentReadAccess,
  requireAgentStudentStatusAccess,
  reassignAgentStudentInTransaction,
  updateAgentStudentStatusInTransaction,
  writeAgentStudentAssignmentAudit,
} from "./student-service.js";
import type { Prisma } from "../../generated/prisma/client.js";

const valid = {
  firstName: "Asha", phone: "+91 98765 43210", dob: "2002-03-04",
  branchId: "branch-a", stateId: "state-a", agentId: "agent-a", assignedEmployeeId: "employee-a",
};

test("agent student intake requires first name, mobile, date of birth, branch, state, and Agent", () => {
  assert.equal(agentStudentCreateSchema.safeParse(valid).success, true);
  for (const key of ["firstName", "phone", "dob", "branchId", "stateId", "agentId"] as const) {
    const incomplete = { ...valid };
    delete incomplete[key];
    assert.equal(agentStudentCreateSchema.safeParse(incomplete).success, false, `${key} is required`);
  }
});

test("same-organization references and active Agent/assignee requirements are explicit", () => {
  assert.deepEqual(agentStudentReferenceWhere.agent("org-a", "agent-x"), { id: "agent-x", organizationId: "org-a", isActive: true });
  assert.deepEqual(agentStudentReferenceWhere.branch("org-a", "branch-x", "state-x"), { id: "branch-x", organizationId: "org-a", stateId: "state-x", isActive: true });
  assert.deepEqual(agentStudentReferenceWhere.college("org-a", "college-x"), { id: "college-x", organizationId: "org-a", isActive: true });
  assert.deepEqual(agentStudentReferenceWhere.assignee("org-a", "employee-x"), { id: "employee-x", organizationId: "org-a", status: "ACTIVE", role: "ADMISSION" });
  assert.deepEqual(buildAgentStudentWhere("org-a"), { organizationId: "org-a", agentId: { not: null } });
  assert.equal(JSON.stringify(buildAgentStudentWhere("org-a", "agent-x")).includes("org-b"), false);
  assert.deepEqual(buildAgentStudentWhere("org-a", undefined, { role: "ADMISSION", permissionScope: "NONE", userId: "employee-a" }), { organizationId: "org-a", agentId: { not: null }, agentAdmissionAssigneeId: "employee-a" });
  assert.deepEqual(buildAgentStudentWhere("org-a", undefined, { role: "ADMISSION", permissionScope: "SELF", userId: "manager-a" }), { organizationId: "org-a", agentId: { not: null } });
  assert.deepEqual(buildAgentStudentWhere("org-a", undefined, { role: "CRM_ORGANIZATION_ADMIN", userId: "admin-a" }), { organizationId: "org-a", agentId: { not: null } });
  assert.deepEqual(buildAgentStudentDetailWhere("org-a", "student-b", { role: "ADMISSION", permissionScope: "NONE", userId: "employee-a" }), { organizationId: "org-a", agentId: { not: null }, agentAdmissionAssigneeId: "employee-a", id: "student-b" });
});

test("assignee activity is flagged without auto-reassignment", () => {
  assert.equal(getAgentStudentAssigneeState(null), "UNASSIGNED");
  assert.equal(getAgentStudentAssigneeState({ role: "ADMISSION", status: "DISABLED" }), "INACTIVE");
  assert.equal(getAgentStudentAssigneeState({ role: "COUNSELLOR", status: "ACTIVE" }), "INACTIVE");
  assert.equal(getAgentStudentAssigneeState({ role: "ADMISSION", status: "ACTIVE" }), "ACTIVE");
});

test("student snapshots preserve intake values after a later Agent edit", () => {
  const agent = { handledBy: "Original source", countryId: "country-a", collegeId: "college-a" };
  const snapshot = agentStudentSnapshots(agent, { countryId: "country-b", collegeId: "college-b" });
  agent.handledBy = "Edited source";
  agent.countryId = "country-c";
  agent.collegeId = "college-c";
  assert.deepEqual(snapshot, { agentHandledBySnapshot: "Original source", agentCountryIdSnapshot: "country-b", agentCollegeIdSnapshot: "college-b" });
});

test("duplicate identity checks normalize phone first, then email, and report all matching records", () => {
  const matches = findAgentStudentIdentityMatches({
    phone: "+91 98765-43210", email: "  ASHA@example.test ",
    students: [{ id: "student-a", name: "Asha", phone: "919876543210", email: "other@example.test", registrationId: "REG-1" }],
    leads: [{ id: "lead-a", name: "Asha Lead", phone: "12345", email: "asha@example.test" }],
  });
  assert.deepEqual(matches.map(({ type, id }) => `${type}:${id}`), ["STUDENT:student-a", "LEAD:lead-a"]);
  assert.equal(matches[0]?.registrationId, "REG-1");
  assert.throws(() => assertNoAgentStudentDuplicates(matches), (error: unknown) =>
    error instanceof ApiError && error.status === 409 && error.reason === "POSSIBLE_DUPLICATE" && error.message.includes("REG-1"),
  );
  assert.doesNotThrow(() => assertNoAgentStudentDuplicates([]));
});

test("Org Admin manages Agent Students and Admission mutation requires agents:manage", () => {
  assert.equal(isAgentStudentReadAllowed("CRM_ORGANIZATION_ADMIN", undefined), true);
  assert.equal(isAgentStudentReadAllowed("ADMISSION", "NONE"), true);
  assert.equal(isAgentStudentReadAllowed("ADMISSION", "ALL"), true);
  requireAgentStudentReadAccess("CRM_ORGANIZATION_ADMIN", undefined);
  assert.doesNotThrow(() => requireAgentStudentCreateAccess("CRM_ORGANIZATION_ADMIN", undefined));
  assert.throws(() => requireAgentStudentCreateAccess("COUNSELLOR", "ALL"), ApiError);
  assert.throws(() => requireAgentStudentCreateAccess("ADMISSION", "NONE"), ApiError);
  assert.doesNotThrow(() => requireAgentStudentCreateAccess("ADMISSION", "ALL"));
  assert.doesNotThrow(() => requireAgentStudentManageAccess("CRM_ORGANIZATION_ADMIN", undefined));
  assert.throws(() => requireAgentStudentManageAccess("COUNSELLOR", "ALL"), ApiError);
  assert.doesNotThrow(() => requireAgentStudentStatusAccess({ role: "CRM_ORGANIZATION_ADMIN", userId: "admin", assignedEmployeeId: "employee" }));
  assert.throws(() => requireAgentStudentStatusAccess({ role: "COUNSELLOR", permissionScope: "ALL", userId: "employee", assignedEmployeeId: "employee" }), (error: unknown) => error instanceof ApiError && error.status === 404);
  assert.throws(() => requireAgentStudentStatusAccess({ role: "ADMISSION", permissionScope: "NONE", userId: "employee-b", assignedEmployeeId: "employee-a" }), (error: unknown) => error instanceof ApiError && error.status === 404);
  assert.doesNotThrow(() => requireAgentStudentStatusAccess({ role: "ADMISSION", permissionScope: "NONE", userId: "employee-a", assignedEmployeeId: "employee-a" }));
  assert.doesNotThrow(() => requireAgentStudentStatusAccess({ role: "ADMISSION", permissionScope: "ALL", userId: "manager", assignedEmployeeId: "employee-a" }));
});

test("reassignment validates active same-organization Admission assignee and writes old/new assignment audit", async () => {
  let audit: unknown;
  let query: unknown;
  let updateData: unknown;
  const tx = {
    student: {
      findFirst: async ({ where }: { where: unknown }) => { query = where; return { id: "student-a", agentAdmissionAssigneeId: "employee-old" }; },
      update: async ({ data }: { data: unknown }) => { updateData = data; return { id: "student-a" }; },
    },
    user: { findFirst: async ({ where }: { where: unknown }) => { assert.deepEqual(where, { id: "employee-new", organizationId: "org-a", role: "ADMISSION", status: "ACTIVE" }); return { id: "employee-new" }; } },
    auditLog: { create: async ({ data }: { data: unknown }) => { audit = data; return {}; } },
  } as unknown as Prisma.TransactionClient;
  await reassignAgentStudentInTransaction(tx, { organizationId: "org-a", studentId: "student-a", newAssigneeId: "employee-new", actorUserId: "manager-a", reason: "Capacity rebalance" });
  assert.deepEqual(query, { organizationId: "org-a", agentId: { not: null }, id: "student-a" });
  assert.deepEqual(updateData, { agentAdmissionAssigneeId: "employee-new" });
  assert.deepEqual(audit, { organizationId: "org-a", actorUserId: "manager-a", action: "admission.agent_student_reassigned", recordType: "Student", recordId: "student-a", metadata: { oldAssigneeId: "employee-old", newAssigneeId: "employee-new", reason: "Capacity rebalance" }, ipAddress: undefined, userAgent: undefined });
  const oldAssigneeFilter = buildAgentStudentWhere("org-a", undefined, { role: "ADMISSION", permissionScope: "NONE", userId: "employee-old" });
  assert.equal(oldAssigneeFilter.agentAdmissionAssigneeId, "employee-old");
  assert.equal({ agentAdmissionAssigneeId: "employee-new" }.agentAdmissionAssigneeId === oldAssigneeFilter.agentAdmissionAssigneeId, false);
});

test("reassignment rejects inactive, non-Admission, and cross-organization targets", async () => {
  const invalidAssignees = [
    { id: "employee-new", organizationId: "org-a", role: "ADMISSION", status: "DISABLED" },
    { id: "employee-new", organizationId: "org-a", role: "COUNSELLOR", status: "ACTIVE" },
    { id: "employee-new", organizationId: "org-b", role: "ADMISSION", status: "ACTIVE" },
  ];
  for (const invalidAssignee of invalidAssignees) {
    const tx = {
      student: { findFirst: async () => ({ id: "student-a", agentAdmissionAssigneeId: "employee-old" }), update: async () => assert.fail("invalid reassignment must not update") },
      user: { findFirst: async ({ where }: { where: { id: string; organizationId: string; role: string; status: string } }) => {
        assert.deepEqual(where, { id: "employee-new", organizationId: "org-a", role: "ADMISSION", status: "ACTIVE" });
        return Object.entries(where).every(([key, value]) => invalidAssignee[key as keyof typeof invalidAssignee] === value) ? { id: invalidAssignee.id } : null;
      } },
      auditLog: { create: async () => assert.fail("invalid reassignment must not audit") },
    } as unknown as Prisma.TransactionClient;
    await assert.rejects(reassignAgentStudentInTransaction(tx, { organizationId: "org-a", studentId: "student-a", newAssigneeId: "employee-new", actorUserId: "manager-a" }), (error: unknown) => error instanceof ApiError && error.status === 400);
  }
});

test("initial assignment audit stores null old assignee and new assignee", async () => {
  let audit: unknown;
  const tx = { auditLog: { create: async ({ data }: { data: unknown }) => { audit = data; return {}; } } } as unknown as Prisma.TransactionClient;
  await writeAgentStudentAssignmentAudit(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "employee-a", oldAssigneeId: null, newAssigneeId: "employee-a" });
  assert.deepEqual(audit, { organizationId: "org-a", actorUserId: "employee-a", action: "admission.agent_student_assigned", recordType: "Student", recordId: "student-a", metadata: { oldAssigneeId: null, newAssigneeId: "employee-a" }, ipAddress: undefined, userAgent: undefined });
});

test("student admission status update requires assignee or manager and verified registration payment", async () => {
  let studentUpdate: unknown;
  let audit: unknown;
  const tx = {
    student: {
      findFirst: async ({ where, select }: { where: unknown; select: { payments: { where: unknown } } }) => {
        assert.deepEqual(where, { organizationId: "org-a", agentId: { not: null }, id: "student-a" });
        assert.deepEqual(select.payments.where, { stage: "REGISTRATION", status: "VERIFIED" });
        return { id: "student-a", statusId: "status-old", agentAdmissionAssigneeId: "employee-a", cancelledAt: null, payments: [{ id: "payment-a" }] };
      },
      update: async ({ data }: { data: unknown }) => { studentUpdate = data; return { id: "student-a", statusId: "status-new", agentAdmissionRemarks: "Checked", status: { id: "status-new", label: "In progress", code: "IN_PROGRESS" } }; },
    },
    fieldBinding: { findUnique: async () => ({ category: "student-status" }) },
    lookupValue: { findFirst: async () => ({ id: "status-new" }) },
    auditLog: { create: async ({ data }: { data: unknown }) => { audit = data; return {}; } },
  } as unknown as Prisma.TransactionClient;
  await updateAgentStudentStatusInTransaction(tx, { organizationId: "org-a", studentId: "student-a", userId: "employee-a", role: "ADMISSION", permissionScope: "NONE", statusId: "status-new", remarks: "Checked" });
  assert.deepEqual(studentUpdate, { statusId: "status-new", agentAdmissionRemarks: "Checked" });
  assert.equal(JSON.stringify(audit).includes("admission.agent_student_status_updated"), true);

  const unpaidTx = {
    student: { findFirst: async () => ({ id: "student-a", statusId: null, agentAdmissionAssigneeId: "employee-a", cancelledAt: null, payments: [] }), update: async () => assert.fail("unverified student must not update") },
  } as unknown as Prisma.TransactionClient;
  await assert.rejects(updateAgentStudentStatusInTransaction(unpaidTx, { organizationId: "org-a", studentId: "student-a", userId: "employee-a", role: "ADMISSION", permissionScope: "NONE", statusId: "status-new" }), (error: unknown) => error instanceof ApiError && error.status === 409);
});

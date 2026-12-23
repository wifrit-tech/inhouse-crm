import assert from "node:assert/strict";
import test from "node:test";
import { handoffVerifiedStudent } from "./payment-handoff.js";

test("repeated handoff keeps an existing application assignment", async () => {
  const state: { applications: Array<{ id: string; collegeId: string; preference: number; assignedToId: string | null }>; history: number; notices: number } = {
    applications: [{ id: "existing", collegeId: "college-a", preference: 1, assignedToId: "employee-existing" }],
    history: 0,
    notices: 0,
  };
  const tx = {
    student: { findFirst: async () => ({ id: "student-a", agentCollegeIdSnapshot: null, applications: [...state.applications] }) },
    college: { findFirst: async () => null },
    employeeCollegeAccess: { findMany: async () => [{ employeeId: "employee-a" }, { employeeId: "employee-b" }] },
    collegeApplication: {
      createMany: async () => ({ count: 0 }),
      findMany: async () => [...state.applications],
      count: async ({ where }: { where: { assignedToId: string } }) => state.applications.filter((item) => item.assignedToId === where.assignedToId).length,
      updateMany: async ({ where, data }: { where: { id: string; assignedToId: null }; data: { assignedToId: string } }) => {
        const application = state.applications.find((item) => item.id === where.id && item.assignedToId === null);
        if (!application) return { count: 0 };
        application.assignedToId = data.assignedToId;
        return { count: 1 };
      },
    },
    collegeApplicationAssignmentHistory: { create: async () => { state.history += 1; } },
    auditLog: { create: async () => undefined },
    notification: { create: async () => { state.notices += 1; } },
  } as never;
  await Promise.all([
    handoffVerifiedStudent(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "accounts-a" }),
    handoffVerifiedStudent(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "accounts-b" }),
  ]);
  assert.equal(state.applications.length, 1);
  assert.equal(state.applications[0]?.assignedToId, "employee-existing");
  assert.equal(state.history, 0);
  assert.equal(state.notices, 0);
});

test("concurrent handoffs create a missing saved agent preference only once", async () => {
  const applications: Array<{ id: string; collegeId: string; preference: number; assignedToId: string | null }> = [];
  const tx = {
    student: { findFirst: async () => ({ id: "student-a", agentCollegeIdSnapshot: "college-a", applications: [...applications] }) },
    college: { findFirst: async () => ({ id: "college-a" }) },
    collegeApplication: {
      createMany: async () => {
        if (applications.length) return { count: 0 };
        applications.push({ id: "app-a", collegeId: "college-a", preference: 1, assignedToId: null });
        return { count: 1 };
      },
      findMany: async () => [...applications],
      count: async () => 0,
      updateMany: async () => ({ count: 0 }),
    },
    employeeCollegeAccess: { findMany: async () => [] },
  } as never;
  const results = await Promise.all([
    handoffVerifiedStudent(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "accounts-a" }),
    handoffVerifiedStudent(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "accounts-b" }),
  ]);
  assert.equal(applications.length, 1);
  assert.equal(results.reduce((count, item) => count + item.created, 0), 1);
});

test("handoff assigns an unassigned application to the accessible employee with the fewest open applications", async () => {
  const application = { id: "app-a", collegeId: "college-a", preference: 1, assignedToId: null as string | null };
  const tx = {
    student: { findFirst: async () => ({ id: "student-a", agentCollegeIdSnapshot: null, applications: [application] }) },
    employeeCollegeAccess: { findMany: async () => [{ employeeId: "employee-a" }, { employeeId: "employee-b" }] },
    collegeApplication: {
      count: async ({ where }: { where: { assignedToId: string } }) => where.assignedToId === "employee-a" ? 4 : 1,
      updateMany: async ({ data }: { data: { assignedToId: string } }) => { application.assignedToId = data.assignedToId; return { count: 1 }; },
    },
    collegeApplicationAssignmentHistory: { create: async () => undefined },
    auditLog: { create: async () => undefined },
    notification: { create: async () => undefined },
  } as never;
  const result = await handoffVerifiedStudent(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "accounts-a" });
  assert.equal(result.assigned, 1);
  assert.equal(application.assignedToId, "employee-b");
});

test("a college with no accessible Admission employee remains unassigned", async () => {
  let appState = { id: "app-a", collegeId: "college-a", preference: 1, assignedToId: null as string | null };
  const tx = {
    student: { findFirst: async () => ({ id: "student-a", agentCollegeIdSnapshot: null, applications: [appState] }) },
    employeeCollegeAccess: { findMany: async () => [] },
    collegeApplication: { count: async () => 0, updateMany: async () => ({ count: 0 }) },
  } as never;
  const result = await handoffVerifiedStudent(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "accounts-a" });
  assert.equal(result.unassigned, 1);
  assert.equal(appState.assignedToId, null);
});

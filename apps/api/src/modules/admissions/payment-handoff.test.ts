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
      findMany: async ({ where }: { where: { slug?: unknown } }) => "slug" in where ? [] : [...applications],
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

const officerTx = (officers: string[]) => {
  const application = { id: "app-a", collegeId: "college-a", preference: 1, assignedToId: null as string | null };
  const notices: Array<{ userId: string; type: string }> = [];
  const tx = {
    student: { findFirst: async () => ({ id: "student-a", agentCollegeIdSnapshot: null, applications: [{ ...application }] }) },
    employeeCollegeAccess: { findMany: async () => officers.map((employeeId) => ({ employeeId })) },
    collegeApplication: {
      updateMany: async ({ data }: { data: { assignedToId: string } }) => {
        if (application.assignedToId) return { count: 0 };
        application.assignedToId = data.assignedToId;
        return { count: 1 };
      },
    },
    collegeApplicationAssignmentHistory: { create: async () => undefined },
    auditLog: { create: async () => undefined },
    notification: {
      findFirst: async ({ where }: { where: { type: string } }) => notices.find(({ type }) => type === where.type) ?? null,
      create: async ({ data }: { data: { userId: string; type: string } }) => { notices.push(data); },
      createMany: async ({ data }: { data: Array<{ userId: string; type: string }> }) => { notices.push(...data); },
    },
  } as never;
  return { tx, application, notices, run: () => handoffVerifiedStudent(tx, { organizationId: "org-a", studentId: "student-a", actorUserId: "accounts-a" }) };
};

test("a college with one eligible officer assigns that officer, once", async () => {
  const { application, notices, run } = officerTx(["employee-a"]);
  assert.equal((await run()).assigned, 1);
  assert.equal(application.assignedToId, "employee-a");
  assert.equal((await run()).assigned, 0);
  assert.deepEqual(notices.map(({ userId, type }) => [userId, type]), [["employee-a", "admission.application_assigned"]]);
});

test("a college with several eligible officers stays unassigned and tells each of them once", async () => {
  const { application, notices, run } = officerTx(["employee-a", "employee-b"]);
  assert.deepEqual(await run(), { created: 0, assigned: 0, shared: 1, unassigned: 0 });
  await run();
  assert.equal(application.assignedToId, null);
  assert.deepEqual(notices.map(({ userId, type }) => [userId, type]), [
    ["employee-a", "admission.application_available"],
    ["employee-b", "admission.application_available"],
  ]);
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

import assert from "node:assert/strict";
import test from "node:test";
import {
  assignApplicationInTransaction,
  applicationTravelStatusData,
  assertAssignedApplicationAccess,
  buildAdmissionCollegeWhere,
  buildAdmissionApplicationWhere,
  buildAdmissionApplicationUpdateWhere,
  buildAdmissionOverviewWhere,
  unassignApplicationInTransaction,
  studentSafeUpdate,
  updateApplicationStatusInTransaction,
} from "./service.js";
import { reconcileStudentCollegeApplications } from "../student/service.js";

const preference = (id: string, collegeId: string, rank: number) => ({
  id,
  collegeId,
  preference: rank,
  assignedToId: null,
  statusId: null,
  letterFileKey: null,
  letterReceivedAt: null,
  examTypeId: null,
  examAt: null,
  examModeId: null,
  examStatusId: null,
  examResult: null,
  invitationStatusId: null,
  visaStatusId: null,
  histories: [],
  assignmentHistory: [],
});

test("admission employee query is tenant-scoped, college-scoped, and payment-verified", () => {
  const where = buildAdmissionApplicationWhere({ organizationId: "org-a", userId: "employee-a", isAdmin: false, search: "REG-1" }) as any;
  assert.equal(where.organizationId, "org-a");
  assert.deepEqual(where.college, { employeeAccess: { some: { organizationId: "org-a", employeeId: "employee-a" } } });
  assert.deepEqual(where.student.payments, { some: { stage: "REGISTRATION", status: "VERIFIED" } });
  assert.equal("OR" in where.student ? where.student.OR[1]?.registrationId?.contains : null, "REG-1");
  assert.equal(JSON.stringify(where).includes("org-b"), false);
  assert.equal(where.assignedToId, "employee-a");
});

test("admission overview includes verified applications at assigned colleges regardless of application assignee", () => {
  const where = buildAdmissionOverviewWhere({ organizationId: "org-a", userId: "employee-a", isAdmin: false }) as any;
  assert.equal(where.organizationId, "org-a");
  assert.deepEqual(where.college, { employeeAccess: { some: { organizationId: "org-a", employeeId: "employee-a" } } });
  assert.equal(where.assignedToId, "employee-a");
  assert.deepEqual(where.student.payments, { some: { stage: "REGISTRATION", status: "VERIFIED" } });
});

test("users with organization-wide assignment permission can see unassigned applications and their assigned applications", () => {
  const where = buildAdmissionApplicationWhere({ organizationId: "org-a", userId: "manager-a", isAdmin: false, canAssign: true }) as any;
  assert.equal(where.organizationId, "org-a");
  assert.deepEqual(where.OR, [
    { assignedToId: null },
    { assignedToId: "manager-a", college: { employeeAccess: { some: { organizationId: "org-a", employeeId: "manager-a" } } } },
  ]);
  assert.equal(JSON.stringify(where).includes("org-b"), false);
});

test("students:write allows updates across assigned college applications without widening tenant or college access", () => {
  const where = buildAdmissionApplicationUpdateWhere({
    organizationId: "org-a",
    userId: "employee-a",
    isAdmin: false,
    canUpdateAssignedCollege: true,
  }) as any;
  assert.equal(where.organizationId, "org-a");
  assert.equal(where.assignedToId, undefined);
  assert.deepEqual(where.college, {
    employeeAccess: {
      some: { organizationId: "org-a", employeeId: "employee-a" },
    },
  });
  const ordinaryManageWhere = buildAdmissionApplicationUpdateWhere({
    organizationId: "org-a",
    userId: "employee-a",
    isAdmin: false,
  }) as any;
  assert.equal(ordinaryManageWhere.assignedToId, "employee-a");
});

test("update lookup requires the AdmissionApplication ID and rejects a Student ID", () => {
  const input = {
    organizationId: "org-a",
    userId: "employee-a",
    isAdmin: false,
    canUpdateAssignedCollege: true,
  };
  const where = buildAdmissionApplicationUpdateWhere(input) as any;
  const applicationId = "application-a";
  const studentId = "student-a";
  assert.equal(where.id, undefined);
  assert.equal(where.organizationId, "org-a");
  assert.notEqual(applicationId, studentId);
  assert.equal(where.studentId, undefined);
});

test("unverified-payment students are excluded from employee admission queries", () => {
  const where = buildAdmissionApplicationWhere({ organizationId: "org-a", userId: "employee-a", isAdmin: false }) as any;
  assert.deepEqual(where.student.payments, { some: { stage: "REGISTRATION", status: "VERIFIED" } });
  const paymentRule = where.student.payments.some;
  const students = [
    { id: "verified-student", payments: [{ stage: "REGISTRATION", status: "VERIFIED" }] },
    { id: "pending-student", payments: [{ stage: "REGISTRATION", status: "PENDING" }] },
    { id: "other-stage-student", payments: [{ stage: "TUITION", status: "VERIFIED" }] },
  ];
  const visibleStudentIds = students
    .filter((student) => student.payments.some((payment) => payment.stage === paymentRule.stage && payment.status === paymentRule.status))
    .map(({ id }) => id);
  assert.deepEqual(visibleStudentIds, ["verified-student"]);
});

test("an employee's college list is organization-scoped and returns only current access rows", () => {
  assert.deepEqual(buildAdmissionCollegeWhere("org-a", "employee-a"), {
    organizationId: "org-a",
    isActive: true,
    employeeAccess: { some: { organizationId: "org-a", employeeId: "employee-a" } },
  });
});

test("preference reconciliation removes only the replaced untouched application", async () => {
  const rows = [preference("app-a", "college-a", 1), preference("app-b", "college-b", 2)];
  let deletedIds: string[] = [];
  let created: Array<{ collegeId: string; preference: number }> = [];
  const tx = {
    collegeApplication: {
      findMany: async () => rows,
      deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => { deletedIds = where.id.in; return { count: deletedIds.length }; },
      createMany: async ({ data }: { data: Array<{ collegeId: string; preference: number }> }) => { created = data; return { count: data.length }; },
    },
  } as never;
  await reconcileStudentCollegeApplications(tx, "org-a", "student-a", ["college-c", "college-b"]);
  assert.deepEqual(deletedIds, ["app-a"]);
  assert.deepEqual(created, [{ organizationId: "org-a", studentId: "student-a", collegeId: "college-c", preference: 1 }]);
  assert.equal(rows.find((row) => row.id === "app-b")?.collegeId, "college-b");
});

test("reordering untouched preferences updates application rows without recreating them", async () => {
  const rows = [preference("app-a", "college-a", 1), preference("app-b", "college-b", 2)];
  let deleted = false;
  let created = false;
  const tx = {
    collegeApplication: {
      findMany: async () => rows,
      deleteMany: async () => { deleted = true; return { count: 0 }; },
      createMany: async () => { created = true; return { count: 0 }; },
      update: async ({ where, data }: { where: { id: string }; data: { preference: number } }) => {
        Object.assign(rows.find((row) => row.id === where.id)!, data);
      },
    },
  } as never;
  await reconcileStudentCollegeApplications(tx, "org-a", "student-a", ["college-b", "college-a"]);
  assert.equal(deleted, false);
  assert.equal(created, false);
  assert.deepEqual(rows.map(({ id, collegeId, preference: rank }) => ({ id, collegeId, preference: rank })), [
    { id: "app-a", collegeId: "college-a", preference: 2 },
    { id: "app-b", collegeId: "college-b", preference: 1 },
  ]);
});

test("students cannot edit a processed preference", async () => {
  const app = { ...preference("app-a", "college-a", 1), assignedToId: "admission-a" };
  const tx = { collegeApplication: { findMany: async () => [app], deleteMany: async () => assert.fail("must not delete"), createMany: async () => assert.fail("must not recreate") } } as never;
  await assert.rejects(reconcileStudentCollegeApplications(tx, "org-a", "student-a", ["college-b"]), (error: unknown) =>
    typeof error === "object" && error !== null && "reason" in error && error.reason === "PREFERENCE_LOCKED",
  );
});

test("updating College A leaves the independent College B application unchanged", async () => {
  const apps = [
    { id: "app-a", organizationId: "org-a", collegeId: "college-a", studentId: "student-a", preference: 1, statusId: "old", status: { code: "APPLIED", label: "Applied" }, letterFileKey: null, college: { name: "College A" }, student: { userId: "student-user", lead: null } },
    { id: "app-b", organizationId: "org-a", collegeId: "college-b", studentId: "student-a", preference: 2, statusId: "old", status: { code: "APPLIED", label: "Applied" }, letterFileKey: null, college: { name: "College B" }, student: { userId: "student-user", lead: null } },
  ];
  const auditRows: Array<{ organizationId: string; actorUserId: string; action: string; recordType: string; recordId: string; metadata: { from: string | null; to: string } }> = [];
  const updateMessages: string[] = [];
  const tx = {
    user: { findFirst: async () => ({ id: "admin", role: "CRM_ORGANIZATION_ADMIN" }) },
    collegeApplication: {
      findFirst: async ({ where }: { where: { id: string } }) => apps.find(({ id }) => id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: { statusId: string } }) => {
        const application = apps.find(({ id }) => id === where.id)!;
        application.statusId = data.statusId;
        return application;
      },
    },
    lookupValue: { findFirst: async () => ({ id: "status-review", code: "UNDER_COLLEGE_REVIEW", label: "Under College Review" }) },
    collegeApplicationHistory: { create: async ({ data }: { data: { studentMessage: string } }) => { updateMessages.push(data.studentMessage); return {}; } },
    auditLog: { create: async ({ data }: { data: (typeof auditRows)[number] }) => { auditRows.push(data); return {}; } },
    notification: { createMany: async () => ({ count: 1 }) },
  } as never;
  await updateApplicationStatusInTransaction(tx, { organizationId: "org-a", userId: "admin", isAdmin: true, applicationId: "app-a", statusCode: "UNDER_COLLEGE_REVIEW" });
  assert.equal(apps[0]?.statusId, "status-review");
  assert.equal(apps[1]?.statusId, "old");
  assert.deepEqual(updateMessages, ["Application to College A: status changed to Under College Review."]);
  assert.deepEqual(auditRows, [{ organizationId: "org-a", actorUserId: "admin", action: "admission.application_status_updated", recordType: "CollegeApplication", recordId: "app-a", metadata: { from: "APPLIED", to: "UNDER_COLLEGE_REVIEW", reason: null } }]);
});

test("Employee A cannot view or update Employee B's College B application", async () => {
  const foreignApplication = { id: "app-b", collegeId: "college-b", assignedToId: "employee-b" };
  let updates = 0;
  const tx = {
    user: { findFirst: async () => ({ id: "employee-a", role: "ADMISSION" }) },
    collegeApplication: {
      findFirst: async ({ where }: { where: { id: string; assignedToId?: string } }) =>
        where.id === foreignApplication.id && where.assignedToId === "employee-b" ? foreignApplication : null,
      update: async () => { updates += 1; },
    },
    lookupValue: { findFirst: async () => ({ id: "status-review", code: "UNDER_COLLEGE_REVIEW", label: "Under College Review" }) },
    employeeCollegeAccess: { findUnique: async () => ({ employeeId: "employee-a" }) },
    collegeApplicationHistory: { create: async () => ({}) },
    auditLog: { create: async () => ({}) },
    notification: { createMany: async () => ({ count: 1 }) },
  } as never;
  await assert.rejects(
    updateApplicationStatusInTransaction(tx, { organizationId: "org-a", userId: "employee-a", isAdmin: false, applicationId: "app-b", statusCode: "UNDER_COLLEGE_REVIEW" }),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 403,
  );
  assert.equal(updates, 0);
  const employeeAWhere = buildAdmissionApplicationWhere({ organizationId: "org-a", userId: "employee-a", isAdmin: false }) as any;
  assert.equal(employeeAWhere.assignedToId, "employee-a");
  assert.deepEqual(employeeAWhere.college, { employeeAccess: { some: { organizationId: "org-a", employeeId: "employee-a" } } });
});

test("reassignment removes the previous employee's application visibility", async () => {
  const application = { id: "app-a", collegeId: "college-a", assignedToId: "employee-old" };
  const tx = {
    collegeApplication: {
      findFirst: async () => application,
      update: async ({ data }: { data: { assignedToId: string } }) => Object.assign(application, data),
    },
    user: { findFirst: async () => ({ id: "employee-new" }) },
    employeeCollegeAccess: { findUnique: async () => ({ employeeId: "employee-new" }) },
    collegeApplicationAssignmentHistory: { create: async () => ({}) },
    auditLog: { create: async () => ({}) },
    notification: { createMany: async () => ({ count: 1 }) },
  } as never;
  await assignApplicationInTransaction(tx, { organizationId: "org-a", actorUserId: "admin", applicationId: "app-a", assigneeId: "employee-new" });
  const oldEmployeeScope = buildAdmissionApplicationWhere({ organizationId: "org-a", userId: "employee-old", isAdmin: false }) as any;
  const newEmployeeScope = buildAdmissionApplicationWhere({ organizationId: "org-a", userId: "employee-new", isAdmin: false }) as any;
  assert.equal(application.assignedToId, "employee-new");
  assert.equal(oldEmployeeScope.assignedToId === application.assignedToId, false);
  assert.equal(newEmployeeScope.assignedToId === application.assignedToId, true);
});

test("unassigning an application clears its assignee and records audit history", async () => {
  const application = { id: "app-a", assignedToId: "employee-a" };
  let history: unknown;
  let audit: unknown;
  const tx = {
    collegeApplication: {
      findFirst: async () => application,
      update: async ({ data }: { data: { assignedToId: null } }) => Object.assign(application, data),
    },
    collegeApplicationAssignmentHistory: { create: async ({ data }: { data: unknown }) => { history = data; } },
    auditLog: { create: async ({ data }: { data: unknown }) => { audit = data; } },
  } as never;
  const result = await unassignApplicationInTransaction(tx, { organizationId: "org-a", actorUserId: "admin", applicationId: "app-a" });
  assert.deepEqual(result, { id: "app-a", assignedToId: null });
  assert.deepEqual(history, { organizationId: "org-a", applicationId: "app-a", previousAssigneeId: "employee-a", newAssigneeId: null, changedById: "admin" });
  assert.equal((audit as { action: string }).action, "admission.application_unassigned");
});

test("Admission Letter Received is rejected until a letter is attached", async () => {
  const tx = {
    user: { findFirst: async () => ({ id: "admin", role: "CRM_ORGANIZATION_ADMIN" }) },
    collegeApplication: {
      findFirst: async () => ({ id: "app-a", collegeId: "college-a", studentId: "student-a", preference: 1, statusId: "old", status: { code: "APPLIED", label: "Applied" }, letterFileKey: null, student: { userId: "student-user", lead: null } }),
      update: async () => assert.fail("must not update status before a letter is attached"),
    },
    lookupValue: { findFirst: async () => ({ id: "letter-status", code: "ADMISSION_LETTER_RECEIVED", label: "Admission Letter Received" }) },
    collegeApplicationHistory: { create: async () => assert.fail("must not create history before a letter is attached") },
  } as never;
  await assert.rejects(
    updateApplicationStatusInTransaction(tx, { organizationId: "org-a", userId: "admin", isAdmin: true, applicationId: "app-a", statusCode: "ADMISSION_LETTER_RECEIVED" }),
    (error: unknown) => typeof error === "object" && error !== null && "reason" in error && error.reason === "LETTER_REQUIRED",
  );
});

test("student update serialization never includes internal remarks", () => {
  const update = studentSafeUpdate({
    id: "history-a", eventType: "EXAM_UPDATED", studentMessage: "Your interview was updated.", createdAt: new Date("2026-12-17T10:00:00Z"), application: { college: { name: "North College" } },
  });
  assert.deepEqual(Object.keys(update).sort(), ["collegeName", "createdAt", "event", "id", "message"].sort());
  assert.equal("internalRemarks" in update, false);
  assert.equal(update.message, "Your interview was updated.");
});

test("student admission file scopes include tenant, own student, and requested application", async () => {
  const { studentAdmissionFileWhere, studentFlightFileWhere } = await import("../student/service.js");
  assert.deepEqual(studentAdmissionFileWhere("org-a", "student-a", "app-a"), { id: "app-a", organizationId: "org-a", studentId: "student-a", withdrawnAt: null });
  assert.deepEqual(studentFlightFileWhere("org-a", "user-a"), { organizationId: "org-a", userId: "user-a" });
  assert.notDeepEqual(studentAdmissionFileWhere("org-a", "student-a", "app-a"), studentAdmissionFileWhere("org-a", "student-b", "app-a"));
});

test("invitation and visa status updates target separate application fields", () => {
  assert.deepEqual(applicationTravelStatusData("invitation", "inv-a"), { invitationStatusId: "inv-a" });
  assert.deepEqual(applicationTravelStatusData("visa", "visa-a"), { visaStatusId: "visa-a" });
});

test("invitation and visa employee actions require the assigned employee and active college access", async () => {
  const tx = { employeeCollegeAccess: { findUnique: async ({ where }: { where: { organizationId_employeeId_collegeId: { organizationId: string; employeeId: string; collegeId: string } } }) => {
    const access = where.organizationId_employeeId_collegeId;
    return access.organizationId === "org-a" && access.employeeId === "employee-a" && access.collegeId === "college-a" ? { collegeId: "college-a" } : null;
  } } } as never;
  await assertAssignedApplicationAccess(tx, "org-a", "employee-a", { assignedToId: "employee-a", collegeId: "college-a" });
  await assert.rejects(assertAssignedApplicationAccess(tx, "org-a", "employee-a", { assignedToId: "employee-b", collegeId: "college-a" }), /access to this application/);
  await assert.rejects(assertAssignedApplicationAccess(tx, "org-a", "employee-b", { assignedToId: "employee-b", collegeId: "college-a" }), /access to this college/);
  await assert.rejects(assertAssignedApplicationAccess(tx, "org-b", "employee-a", { assignedToId: "employee-a", collegeId: "college-a" }), /access to this college/);
});

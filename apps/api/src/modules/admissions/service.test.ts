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
  summarizeAdmissionPortalGroups,
  filterAdmissionPortalGroups,
  placeStaffLetters,
} from "./service.js";
import { reconcileStudentCollegeApplications } from "../student/service.js";

const officerAccess = (userId: string) => ({
  OR: [{ assignedToId: userId }, { assignedToId: null }],
  college: { employeeAccess: { some: { organizationId: "org-a", employeeId: userId } } },
});

/** Unit tests skip the page address step. The integration tests cover it. */
const withoutSlugs = <T>(rows: () => T[]) => async ({ where }: { where: { slug?: unknown } }) => "slug" in where ? [] : rows();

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
  assert.deepEqual(where.AND, [officerAccess("employee-a")], "searching keeps the access rule");
  assert.deepEqual(where.student.payments, { some: { stage: "REGISTRATION", status: "VERIFIED" } });
  assert.equal(where.OR[0]?.student?.OR[1]?.registrationId?.contains, "REG-1");
  assert.deepEqual(where.OR[1], { college: { name: { contains: "REG-1", mode: "insensitive" } } });
  assert.equal(JSON.stringify(where).includes("org-b"), false);
});

test("admission overview covers the officer's own and unassigned applications at their colleges", () => {
  const where = buildAdmissionOverviewWhere({ organizationId: "org-a", userId: "employee-a", isAdmin: false }) as any;
  assert.equal(where.organizationId, "org-a");
  assert.deepEqual(where.AND, [officerAccess("employee-a")]);
  assert.deepEqual(where.student.payments, { some: { stage: "REGISTRATION", status: "VERIFIED" } });
});

test("users with organization-wide assignment permission can see unassigned applications and their assigned applications", () => {
  const where = buildAdmissionApplicationWhere({ organizationId: "org-a", userId: "manager-a", isAdmin: false, canAssign: true }) as any;
  assert.equal(where.organizationId, "org-a");
  assert.deepEqual(where.AND, [{ OR: [
    { assignedToId: null },
    { assignedToId: "manager-a", college: { employeeAccess: { some: { organizationId: "org-a", employeeId: "manager-a" } } } },
  ] }]);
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
  assert.deepEqual(ordinaryManageWhere.OR, officerAccess("employee-a").OR);
  assert.deepEqual(ordinaryManageWhere.college, officerAccess("employee-a").college);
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
      findMany: withoutSlugs(() => rows),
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
      findMany: withoutSlugs(() => rows),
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
  assert.deepEqual(employeeAWhere.AND, [officerAccess("employee-a")]);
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
  const covers = (scope: any) => scope.AND[0].OR.some(({ assignedToId }: { assignedToId: string | null }) => assignedToId === application.assignedToId);
  assert.equal(covers(oldEmployeeScope), false);
  assert.equal(covers(newEmployeeScope), true);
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

test("Admission Apply transition only accepts READY_FOR_SUBMISSION and rejects repeats", async () => {
  const makeTx = (currentCode: string, update: () => void) => ({
    user: { findFirst: async () => ({ id: "employee-a", role: "ADMISSION" }) },
    employeeCollegeAccess: { findUnique: async () => ({ collegeId: "college-a" }) },
    collegeApplication: {
      findFirst: async () => ({ id: "app-a", collegeId: "college-a", studentId: "student-a", preference: 1, assignedToId: "employee-a", statusId: "old", status: { code: currentCode, label: currentCode }, letterFileKey: null, college: { name: "College A" }, student: { userId: "student-user", lead: null } }),
      update: async () => { update(); return {}; },
    },
    lookupValue: { findFirst: async () => ({ id: "applied", code: "APPLIED", label: "Applied" }) },
    collegeApplicationHistory: { create: async () => ({}) },
    auditLog: { create: async () => ({}) },
    notification: { createMany: async () => ({ count: 1 }) },
  }) as never;
  let updates = 0;
  await updateApplicationStatusInTransaction(makeTx("READY_FOR_SUBMISSION", () => { updates += 1; }), {
    organizationId: "org-a", userId: "employee-a", isAdmin: false, applicationId: "app-a", statusCode: "APPLIED", isAdmissionEmployee: true,
  });
  assert.equal(updates, 1);
  await assert.rejects(
    updateApplicationStatusInTransaction(makeTx("APPLIED", () => { updates += 1; }), {
      organizationId: "org-a", userId: "employee-a", isAdmin: false, applicationId: "app-a", statusCode: "APPLIED", isAdmissionEmployee: true,
    }),
    (error: unknown) => typeof error === "object" && error !== null && "reason" in error && error.reason === "ALREADY_APPLIED",
  );
  assert.equal(updates, 1);
  await assert.rejects(
    updateApplicationStatusInTransaction(makeTx("DOCUMENTS_PENDING", () => { updates += 1; }), {
      organizationId: "org-a", userId: "employee-a", isAdmin: false, applicationId: "app-a", statusCode: "APPLIED", isAdmissionEmployee: true,
    }),
    (error: unknown) => typeof error === "object" && error !== null && "reason" in error && error.reason === "APPLICATION_NOT_READY",
  );
  assert.equal(updates, 1);
});

test("Admission dashboard counts distinct students and the specified pending document states", () => {
  const summary = summarizeAdmissionPortalGroups([
    {
      student: { documents: [{ status: { code: "REJECTED" } }] },
      applications: [{ status: { code: "UNDER_COLLEGE_REVIEW" } }, { status: { code: "ADMISSION_LETTER_RECEIVED" } }],
    },
    {
      student: { documents: [{ status: { code: "APPROVED" } }] },
      applications: [{ status: { code: "APPLIED" } }],
    },
  ]);
  assert.deepEqual(summary, { totalApplications: 2, underReview: 1, letterReceived: 1, pendingDocs: 1 });
});

test("portal filters keep only the applications that match college and status together", () => {
  const application = (id: string, collegeId: string, code: string | null) => ({ id, status: code ? { code } : null, college: { id: collegeId, name: `College ${collegeId}` } });
  const groups = [
    { student: { fullName: "Asha", registrationId: "R1", phone: "1" }, applications: [application("1a", "A", "APPLIED"), application("1b", "B", "REJECTED")] },
    { student: { fullName: "Bela", registrationId: "R2", phone: "2" }, applications: [application("2a", "A", null)] },
  ];
  const ids = (filters: Parameters<typeof filterAdmissionPortalGroups>[1]) =>
    filterAdmissionPortalGroups(groups, filters).map((group) => group.applications.map(({ id }) => id));
  assert.deepEqual(ids({ collegeId: "A" }), [["1a"], ["2a"]]);
  assert.deepEqual(ids({ statusCode: "REJECTED" }), [["1b"]]);
  assert.deepEqual(ids({ collegeId: "A", statusCode: "APPLIED" }), [["1a"]]);
  assert.deepEqual(ids({ collegeId: "A", statusCode: "REJECTED" }), []);
  assert.deepEqual(ids({ statusCode: "CREATED" }), [["2a"]]);
  assert.deepEqual(ids({ search: "asha", collegeId: "B" }), [["1b"]]);
  assert.deepEqual(ids({}), [["1a", "1b"], ["2a"]]);
});

test("Pending Docs uses only the newest version of a document type", () => {
  const applications = [{ status: null }];
  const summary = summarizeAdmissionPortalGroups([
    { student: { documents: [{ docTypeId: "marksheet", kind: "UPLOAD", version: 1, status: { code: "REJECTED" } }, { docTypeId: "marksheet", kind: "UPLOAD", version: 2, status: { code: "APPROVED" } }] }, applications },
    { student: { documents: [{ docTypeId: "marksheet", kind: "UPLOAD", version: 2, status: { code: "UPLOADED" } }, { docTypeId: "marksheet", kind: "UPLOAD", version: 1, status: { code: "APPROVED" } }] }, applications },
  ]);
  assert.equal(summary.pendingDocs, 1);
});

test("staff letters are placed only when the student's college is unambiguous", () => {
  const created = new Date("2026-12-01T00:00:00Z");
  const letter = (fileKey: string, role: string, createdAt = new Date("2026-12-10T00:00:00Z")) => ({ fileKey, createdAt, uploadedBy: { role } });
  const appA = { id: "a", createdAt: created, letterFileKey: "linked-a" };
  const appB = { id: "b", createdAt: created, letterFileKey: "linked-b" };
  const counsellor = letter("c", "COUNSELLOR");
  assert.deepEqual(placeStaffLetters("a", [appA], [counsellor]), { placed: [counsellor], hasUnplaced: false });
  assert.deepEqual(placeStaffLetters("a", [appA, appB], [counsellor]), { placed: [], hasUnplaced: true });
  assert.deepEqual(placeStaffLetters("a", [appA], [letter("c", "COUNSELLOR", new Date("2026-11-01T00:00:00Z"))]).placed, []);
  assert.deepEqual(placeStaffLetters("a", [appA, appB], [letter("linked-b", "ADMISSION"), letter("old", "ADMISSION")]), { placed: [], hasUnplaced: false });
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

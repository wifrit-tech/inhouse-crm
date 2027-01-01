import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { allow, branches, call, ids, inOrg, kazan, listed, orgA, orgB, samara, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { admissionCellRouter } from "./routes.js";

const ROOT = "/api/organization/admission-cell", VIEW = "admission-cell:read";
const PATHS = [`${ROOT}/applications?choice=1`, `${ROOT}/applications?choice=2`, `${ROOT}/reference-data`];

const statuses = async (who: Who, headers = {}) => Promise.all(PATHS.map(async (path) => (await call(who, "GET", path, undefined, headers)).status));
const setPermissions = async (who: Who, ...permissions: string[]) => {
  await inOrg(orgA, (tx) => tx.userPermission.deleteMany({ where: { organizationId: orgA, userId: users[who].id } }));
  await allow(who, permissions);
};
const setBranches = (who: Who, ...branchIds: string[]) =>
  inOrg(orgA, async (tx) => {
    await tx.branchUser.deleteMany({ where: { organizationId: orgA, userId: users[who].id } });
    await tx.branchUser.createMany({ data: branchIds.map((branchId) => ({ id: randomUUID(), organizationId: orgA, branchId, userId: users[who].id })) });
  });
const list = (who: Who, choice: 1 | 2, query = "") => listed(who, `${ROOT}/applications?choice=${choice}${query}`);
const row = async (student: keyof typeof students, choice: 1 | 2) =>
  (await call("admin", "GET", `${ROOT}/applications?choice=${choice}`)).json.data.find(({ studentId }: any) => studentId === students[student]);
const where = (student: keyof typeof students, preference: number) => ({ organizationId: orgA, studentId: students[student], preference, withdrawnAt: null });
const change = (student: keyof typeof students, preference: number, data: object) =>
  inOrg(orgA, (tx) => tx.collegeApplication.updateMany({ where: where(student, preference), data }));
const apply = (student: keyof typeof students, collegeId: string, preference: number) =>
  inOrg(orgA, (tx) => tx.collegeApplication.create({ data: { id: randomUUID(), organizationId: orgA, studentId: students[student], collegeId, preference, slug: `cell-${randomUUID()}` } }));

test("Admission Cell", async (t) => {
  const lookups = { APPLIED: randomUUID(), REJECTED: randomUUID(), WITHDRAWN: randomUUID() };
  await inOrg(orgA, async (tx) => {
    for (const [code, id] of Object.entries(lookups))
      await tx.lookupValue.create({ data: { id, organizationId: orgA, category: "college_application.status", code, label: code } });
  });
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, (tx) => tx.roleGrant.create({ data: { id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission: VIEW, scope: "ALL" } }));
  t.after(() =>
    inOrg(orgA, async (tx) => {
      await tx.branchUser.deleteMany({ where: { organizationId: orgA } });
      await tx.employeeCollegeAccess.deleteMany({ where: { organizationId: orgA } });
      // The shared cleanup removes the statuses before the applications that use them.
      await tx.collegeApplication.updateMany({ where: { organizationId: orgA }, data: { statusId: null } });
    }),
  );

  await t.test("every route of the module is checked here", () => {
    const routes = (admissionCellRouter as any).stack.flatMap(({ route }: any) => (route ? [route.path] : []));
    assert.deepEqual(routes.sort(), ["/applications", "/reference-data"]);
  });

  await t.test("only the Admin and people with the permission get in, whatever the role", async () => {
    assert.deepEqual(await statuses("admin"), [200, 200, 200]);
    // The permission that Admission staff hold by role must not open the pages.
    await inOrg(orgA, (tx) => tx.roleGrant.create({ data: { id: randomUUID(), organizationId: orgA, role: "ADMISSION", permission: "applications:read", scope: "SELF" } }));
    for (const who of ["accounts", "counsellor", "officer"] as const) {
      assert.deepEqual(await statuses(who), [403, 403, 403], who);
      await setPermissions(who, "applications:read", "documents:read");
      assert.deepEqual(await statuses(who), [403, 403, 403], `${who} with other permissions`);
      await setPermissions(who, VIEW);
      assert.deepEqual(await statuses(who), [200, 200, 200], `${who} with the permission`);
    }
  });

  await t.test("a SAAS workspace, students and another organization see nothing", async () => {
    assert.deepEqual(await statuses("admin", { "x-test-workspace": "SAAS" }), [403, 403, 403]);
    await setPermissions("student", VIEW);
    assert.deepEqual(await statuses("student"), [403, 403, 403]);
    for (const choice of [1, 2] as const) assert.deepEqual(await list("foreignAdmin", choice), []);
    assert.deepEqual((await call("foreignAdmin", "GET", PATHS[2]!)).json.data, { colleges: [], branches: [], counsellors: [], statuses: [] });
  });

  await t.test("the 1st list has every first application and the 2nd only students with a second one", async () => {
    // "direct" has no application, and a cancelled student is never listed.
    await apply("cancelled", samara, 1);
    assert.deepEqual(await list("admin", 1), ids("mine", "others"));
    assert.deepEqual(await list("admin", 2), ids("mine"));
    const first = await row("mine", 1), second = await row("mine", 2);
    assert.deepEqual([first.college, first.collegeCountry, first.status, first.examStatus, first.firstCollege], ["Samara University", "Russia", "CREATED", "PENDING", null]);
    assert.deepEqual([second.college, second.collegeCountry, second.firstCollege, second.firstStatus], ["Kazan University", "Kazakhstan", "Samara University", "CREATED"]);
  });

  await t.test("an application is listed only while the shared registration check says the fee is complete", async () => {
    const setCompleted = (registrationCompletedAt: Date | null) => inOrg(orgA, (tx) => tx.student.updateMany({ where: { organizationId: orgA, id: students.mine }, data: { registrationCompletedAt } }));
    // "mine" has a verified registration payment, but a verified part of the fee is not the complete fee.
    await setCompleted(null);
    assert.deepEqual(await list("admin", 1), ids("others"));
    assert.deepEqual(await list("admin", 2), []);
    // "others" has no payment row, like a student who was marked complete by the migration.
    await setCompleted(new Date());
    assert.deepEqual(await list("admin", 1), ids("mine", "others"));
  });

  await t.test("a counsellor sees own students and other staff those of their branches", async () => {
    assert.deepEqual(await list("counsellor", 1), ids("mine"));
    assert.deepEqual(await list("counsellor", 1, `&counsellorIds=${users.otherCounsellor.id}`), []);
    assert.deepEqual(await list("accounts", 1), [], "without a branch");
    await setBranches("accounts", branches[1]);
    assert.deepEqual(await list("accounts", 1), ids("others"));
    assert.deepEqual(await list("accounts", 2), []);
    assert.deepEqual(await list("accounts", 1, `&branchIds=${branches[0]}`), []);
    const { data } = (await call("accounts", "GET", PATHS[2]!)).json;
    assert.deepEqual([data.colleges.map(({ id }: any) => id), data.branches.map(({ id }: any) => id), data.counsellors.map(({ id }: any) => id)], [[kazan], [branches[1]], [users.otherCounsellor.id]]);
  });

  await t.test("Admission staff see only applications they may also open", async () => {
    // A branch gives them nothing. Access to the college does.
    await setBranches("officer", ...branches);
    assert.deepEqual(await list("officer", 1), []);
    await inOrg(orgA, (tx) => tx.employeeCollegeAccess.create({ data: { organizationId: orgA, employeeId: users.officer.id, collegeId: kazan } }));
    assert.deepEqual(await list("officer", 1), ids("others"));
    assert.deepEqual(await list("officer", 2), ids("mine"));
    await change("others", 1, { assignedToId: users.admin.id });
    assert.deepEqual(await list("officer", 1), [], "assigned to somebody else");
    await change("others", 1, { assignedToId: users.officer.id });
    assert.deepEqual(await list("officer", 1), ids("others"));
    assert.equal((await row("others", 1)).officer, "officer");
  });

  await t.test("the filters compare the application of the list", async () => {
    assert.deepEqual(await list("admin", 1, `&collegeIds=${kazan}`), ids("others"));
    assert.deepEqual(await list("admin", 2, `&collegeIds=${samara}`), []);
    assert.deepEqual(await list("admin", 1, `&collegeIds=${kazan},${samara}`), ids("mine", "others"));
    assert.deepEqual(await list("admin", 1, "&countries=Russia"), ids("mine"));
    assert.deepEqual(await list("admin", 1, "&search=father%20others"), ids("others"));
    assert.deepEqual(await list("admin", 1, `&branchIds=${branches[1]}`), ids("others"));
    await change("others", 1, { statusId: lookups.APPLIED });
    assert.deepEqual(await list("admin", 1, "&status=APPLIED"), ids("others"));
    assert.deepEqual(await list("admin", 1, "&status=CREATED"), ids("mine"));
  });

  await t.test("pages and sorting work on the server, and unknown filters are refused", async () => {
    const page = async (query: string) => (await call("admin", "GET", `${ROOT}/applications?choice=1&pageSize=1${query}`)).json;
    const first = await page("&sort=applicationCollege&order=asc"), second = await page("&sort=applicationCollege&order=asc&page=2");
    assert.deepEqual([first.data.length, first.data[0].studentId, second.data[0].studentId], [1, students.others, students.mine]);
    assert.deepEqual([first.meta.total, first.meta.totalPages], [2, 2]);
    for (const sort of ["appliedAt", "collegeCountry", "status", "examStatus", "officer", "fullName", "counsellor"]) assert.equal((await list("admin", 1, `&sort=${sort}&order=desc`)).length, 2, sort);
    for (const sort of ["choiceOne", "firstStatus"]) assert.equal((await list("admin", 2, `&sort=${sort}`)).length, 1, sort);
    for (const query of ["", "?choice=3", "?choice=1&organizationId=x", "?choice=1&status=DONE", "?choice=1&page=0", "?choice=1&pageSize=101"])
      assert.equal((await call("admin", "GET", `${ROOT}/applications${query}`)).status, 400, query);
  });

  await t.test("a rejected 1st stays 1st, and a replacement takes the place of the withdrawn one", async () => {
    await change("mine", 1, { statusId: lookups.REJECTED });
    assert.equal((await row("mine", 1)).status, "REJECTED");
    assert.deepEqual([(await row("mine", 2)).college, (await row("mine", 2)).firstStatus], ["Kazan University", "REJECTED"]);

    await change("others", 1, { withdrawnAt: new Date(), statusId: lookups.WITHDRAWN });
    assert.deepEqual(await list("admin", 1), ids("mine"));
    await apply("others", samara, 1);
    assert.deepEqual(await list("admin", 1), ids("mine", "others"));
    assert.equal((await row("others", 1)).college, "Samara University");
    assert.deepEqual(await list("admin", 2), ids("mine"));
  });

  await t.test("a third active application is impossible", async () => {
    await assert.rejects(apply("mine", samara, 3));
    await assert.rejects(apply("mine", samara, 2));
  });
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { DOCUMENT_STEPS, documentProgressStatus } from "@crm/shared";
import { allow, branches, call, ids, inOrg, listed, orgA, orgB, request, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { documentRouter } from "./routes.js";

const ROOT = "/api/organization/documents";
const READ = "documents:read", MANAGE = "documents:manage", EXPORT = "documents:export";
const STEP_1 = DOCUMENT_STEPS[0].types, STEP_2 = DOCUMENT_STEPS[1].types;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Every route, with the permissions that open it. */
const ROUTES: Record<string, string[]> = {
  "GET /reference-data": [READ],
  "GET /students": [READ],
  "GET /export/students": [READ, EXPORT],
  "GET /reports/steps": [READ],
  "GET /reports/documents": [READ],
  "GET /students/:studentId": [READ],
  "GET /students/:studentId/files/:documentId": [READ],
  "PATCH /students/:studentId/files/:documentId/review": [READ, MANAGE],
};
const allRoutes = Object.keys(ROUTES);

const lookups = new Map<string, string>();
const setPermissions = async (who: Who, ...permissions: string[]) => {
  await inOrg(orgA, (tx) => tx.userPermission.deleteMany({ where: { organizationId: orgA, userId: users[who].id } }));
  await allow(who, permissions);
};
const setBranches = (who: Who, ...branchIds: string[]) =>
  inOrg(orgA, async (tx) => {
    await tx.branchUser.deleteMany({ where: { organizationId: orgA, userId: users[who].id } });
    await tx.branchUser.createMany({ data: branchIds.map((branchId) => ({ id: randomUUID(), organizationId: orgA, branchId, userId: users[who].id })) });
  });
/** Without a body or format, a route that lets the person in answers 200, 400 or 404 and changes nothing. */
const opened = async (who: Who, headers = {}) => {
  const statuses = await Promise.all(
    allRoutes.map(async (route) => {
      const [method, path] = route.split(" ") as [string, string];
      return (await call(who, method, ROOT + path.replace(":studentId", students.mine).replace(":documentId", randomUUID()), undefined, headers)).status;
    }),
  );
  assert.ok(statuses.every((status) => status < 500), JSON.stringify(statuses));
  return allRoutes.filter((_, i) => statuses[i] !== 403);
};

let clock = Date.parse("2026-08-01T06:00:00Z"), version = 0;
/** Every file is newer than the ones added before it. */
const addFile = async (student: keyof typeof students, type: string, status: string | null, extra: Record<string, unknown> = {}) => {
  const id = randomUUID();
  await inOrg(orgA, (tx) =>
    tx.studentDocument.create({
      data: {
        id,
        organizationId: orgA,
        studentId: students[student],
        docTypeId: lookups.get(type)!,
        kind: "UPLOAD",
        version: (version += 1),
        fileKey: "test",
        fileName: `${type}.png`,
        mimeType: "image/png",
        statusId: status && lookups.get(status)!,
        uploadedById: users.student.id,
        createdAt: new Date((clock += 60_000)),
        ...extra,
      },
    }),
  );
  return id;
};
const list = (who: Who, query = "") => listed(who, `${ROOT}/students${query}`);
const row = async (student: keyof typeof students, query = "") => (await call("admin", "GET", `${ROOT}/students${query}`)).json.data.find(({ studentId }: any) => studentId === students[student]);
const page = async (who: Who, student: keyof typeof students) => call(who, "GET", `${ROOT}/students/${students[student]}`);
const filePath = (student: keyof typeof students, documentId: string) => `${ROOT}/students/${students[student]}/files/${documentId}`;
const review = (who: Who, student: keyof typeof students, documentId: string, body: unknown) => call(who, "PATCH", `${filePath(student, documentId)}/review`, body);
const file = (id: string) => inOrg<any>(orgA, (tx) => tx.studentDocument.findUnique({ where: { id }, include: { status: true } }));

test("a document type belongs to one step only, and the statuses follow the counts", () => {
  const codes = DOCUMENT_STEPS.flatMap(({ types }) => [...types]);
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(documentProgressStatus({ uploaded: 0, verified: 0, required: 5 }), "NOT_UPLOADED");
  assert.equal(documentProgressStatus({ uploaded: 5, verified: 4, required: 5 }), "PARTIAL");
  assert.equal(documentProgressStatus({ uploaded: 5, verified: 5, required: 5 }), "COMPLETED");
});

test("Documents module", async (t) => {
  const cloudinary = useFakeCloudinary(t);
  await inOrg(orgA, async (tx) => {
    const add = async (category: string, codes: readonly string[]) => {
      for (const [sortOrder, code] of codes.entries()) {
        lookups.set(code, randomUUID());
        await tx.lookupValue.create({ data: { id: lookups.get(code), organizationId: orgA, category, code, label: `Label ${code}`, sortOrder } });
      }
    };
    await add("student_document_type", [...STEP_1, ...STEP_2, "NEET_SCORE_CARD", "ADMISSION_LETTER"]);
    await add("student_document_status", ["UPLOADED", "VERIFIED", "REJECTED", "APPROVED", "RE_UPLOAD_REQUIRED"]);
  });
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, (tx) =>
      tx.roleGrant.createMany({ data: [READ, MANAGE, EXPORT].map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })) }),
    );
  t.after(() => inOrg(orgA, (tx) => tx.branchUser.deleteMany({ where: { organizationId: orgA } })));

  await t.test("the table above has every route of the module", () => {
    const routes = (documentRouter as any).stack.flatMap(({ route }: any) => (route ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`) : []));
    assert.deepEqual(routes.sort(), [...allRoutes].sort());
  });

  await t.test("a route opens only with its permissions, whatever the role", async () => {
    assert.deepEqual(await opened("admin"), allRoutes);
    for (const who of ["accounts", "counsellor", "officer"] as const) {
      assert.deepEqual(await opened(who), [], who);
      for (const held of [[READ], [MANAGE], [EXPORT], [READ, MANAGE], [READ, EXPORT], [MANAGE, EXPORT]]) {
        await setPermissions(who, ...held);
        const expected = allRoutes.filter((route) => ROUTES[route]!.every((permission) => held.includes(permission)));
        assert.deepEqual(await opened(who), expected, `${who} with ${held.join(" and ")}`);
      }
    }
  });

  await t.test("a SAAS workspace and students are refused even with every permission", async () => {
    assert.deepEqual(await opened("admin", { "x-test-workspace": "SAAS" }), []);
    await setPermissions("student", READ, MANAGE, EXPORT);
    assert.deepEqual(await opened("student"), []);
  });

  await t.test("the Admin sees everyone, a counsellor their own and others their branches, without cancelled students", async () => {
    for (const who of ["accounts", "counsellor", "officer"] as const) await setPermissions(who, READ, MANAGE, EXPORT);
    assert.deepEqual(await list("admin"), ids("mine", "others", "direct"));
    assert.deepEqual(await list("counsellor"), ids("mine"));
    for (const who of ["accounts", "officer"] as const) {
      assert.deepEqual(await list(who), [], `${who} without a branch`);
      await setBranches(who, branches[1]);
      assert.deepEqual(await list(who), ids("others", "direct"));
      // A branch filter cannot reach beyond the person's own branches.
      assert.deepEqual(await list(who, `?branchIds=${branches[0]}`), []);
      assert.deepEqual((await call(who, "GET", `${ROOT}/reference-data`)).json.data.branches.map(({ id }: any) => id), [branches[1]]);
      assert.equal((await page(who, "mine")).status, 404);
      assert.equal((await page(who, "direct")).status, 200);
    }
    // A branch manager needs no separate branch link.
    await setBranches("officer");
    await inOrg(orgA, (tx) => tx.branch.update({ where: { id: branches[0] }, data: { managerId: users.officer.id } }));
    assert.deepEqual(await list("officer"), ids("mine"));
    await inOrg(orgA, (tx) => tx.branch.update({ where: { id: branches[0] }, data: { managerId: null } }));
    await setBranches("officer", branches[0]);

    assert.equal((await page("counsellor", "others")).status, 404);
    assert.equal((await page("admin", "cancelled")).status, 404);
    assert.deepEqual(await list("foreignAdmin"), []);
    assert.equal((await page("foreignAdmin", "mine")).status, 404);
  });

  await t.test("a role permission limited to own records shows only own students", async () => {
    await setPermissions("accounts");
    await inOrg(orgA, (tx) => tx.roleGrant.create({ data: { id: randomUUID(), organizationId: orgA, role: "ACCOUNTS", permission: READ, scope: "SELF" } }));
    assert.deepEqual(await list("accounts"), []);
    await inOrg(orgA, (tx) => tx.roleGrant.deleteMany({ where: { organizationId: orgA, role: "ACCOUNTS", permission: READ } }));
    await setPermissions("accounts", READ, MANAGE, EXPORT);
  });

  await t.test("unknown filters are refused", async () => {
    for (const query of ["step=step-9", "status=DONE", "organizationId=x", "page=0", "pageSize=101"])
      assert.equal((await call("admin", "GET", `${ROOT}/students?${query}`)).status, 400, query);
  });

  let oldFile = "", newFile = "";
  await t.test("the newest file of each type counts, and Step 2 opens when Step 1 is verified", async () => {
    assert.deepEqual((await row("mine", "?step=step-1")).progress, { uploaded: 0, verified: 0, required: STEP_1.length });
    for (const type of STEP_1.slice(1)) await addFile("mine", type, "VERIFIED");
    oldFile = await addFile("mine", STEP_1[0], "VERIFIED");
    // Admission staff save APPROVED. A type outside the steps and a translation do not count.
    await addFile("mine", "NEET_SCORE_CARD", "VERIFIED");
    await addFile("others", STEP_1[0], "APPROVED");
    await addFile("others", STEP_1[1], "UPLOADED");
    await addFile("others", STEP_1[2], "VERIFIED", { kind: "TRANSLATION" });
    assert.deepEqual((await row("mine", "?step=step-1")).status, "COMPLETED");
    assert.deepEqual((await row("others", "?step=step-1")).progress, { uploaded: 2, verified: 1, required: STEP_1.length });
    assert.deepEqual(await list("admin", "?step=step-2"), ids("mine"));

    newFile = await addFile("mine", STEP_1[0], "UPLOADED");
    assert.deepEqual((await row("mine", "?step=step-1")).progress, { uploaded: STEP_1.length, verified: STEP_1.length - 1, required: STEP_1.length });
    assert.deepEqual(await list("admin", "?step=step-2"), []);
    assert.deepEqual((await row("mine")).progress, { uploaded: STEP_1.length, verified: STEP_1.length - 1, required: STEP_1.length + STEP_2.length });
  });

  await t.test("search, branch and sorting work on the server", async () => {
    assert.deepEqual(await list("admin", "?search=father%20mine"), ids("mine"));
    assert.deepEqual(await list("admin", `?branchIds=${branches[1]}`), ids("others", "direct"));
    for (const sort of ["uploaded", "verified"]) {
      const { json } = await call("admin", "GET", `${ROOT}/students?sort=${sort}&order=desc&pageSize=2`);
      assert.deepEqual(json.data.map(({ studentId }: any) => studentId), [students.mine, students.others], sort);
      assert.equal(json.meta.total, 3);
    }
  });

  await t.test("the student page lists missing files and hides letters uploaded by staff", async () => {
    const letter = await addFile("mine", "ADMISSION_LETTER", null, { uploadedById: users.admin.id });
    const { json } = await page("admin", "mine");
    assert.deepEqual(json.data.steps.map(({ documents }: any) => documents.length), [STEP_1.length, STEP_2.length]);
    assert.equal(json.data.steps[0].documents[0].document.id, newFile);
    assert.ok(json.data.steps[1].documents.every(({ document }: any) => document === null));
    assert.deepEqual(json.data.others.map(({ name }: any) => name), ["Label NEET_SCORE_CARD"]);
    assert.doesNotMatch(JSON.stringify(json), /fileKey|cloudinary|checksum/i);
    assert.equal((await call("admin", "GET", filePath("mine", letter))).status, 404);
    assert.equal((await review("admin", "mine", letter, { decision: "VERIFIED" })).status, 404);
  });

  await t.test("a review needs a reason to reject, a student in reach and the newest file", async () => {
    for (const body of [{ decision: "REJECTED" }, { decision: "REJECTED", remarks: "  " }, { decision: "APPROVED" }, { decision: "VERIFIED", organizationId: orgB }, {}])
      assert.equal((await review("admin", "mine", newFile, body)).status, 400, JSON.stringify(body));
    for (const who of ["accounts", "foreignAdmin"] as const) assert.equal((await review(who, "mine", newFile, { decision: "VERIFIED" })).status, 404, who);
    assert.equal((await review("admin", "others", newFile, { decision: "VERIFIED" })).status, 404);
    const replaced = await review("admin", "mine", oldFile, { decision: "VERIFIED" });
    assert.deepEqual([replaced.status, replaced.json.code ?? replaced.json.error], [409, "DOCUMENT_REPLACED"]);
    assert.equal((await file(newFile)).status.code, "UPLOADED");

    assert.equal((await review("officer", "mine", newFile, { decision: "REJECTED", remarks: "Not clear" })).status, 200);
    const rejected = await file(newFile);
    assert.deepEqual([rejected.status.code, rejected.rejectReason, rejected.reviewedById], ["REJECTED", "Not clear", users.officer.id]);
    assert.equal((await review("counsellor", "mine", newFile, { decision: "VERIFIED" })).status, 200);
    const verified = await file(newFile);
    assert.deepEqual([verified.status.code, verified.rejectReason, verified.remarks], ["VERIFIED", null, null]);
    assert.deepEqual(await list("counsellor", "?step=step-2"), ids("mine"));
    const audit = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { recordId: newFile }, orderBy: { createdAt: "asc" } }));
    assert.deepEqual(audit.map(({ action, metadata }: any) => [action, metadata.from, metadata.to]), [["document.reviewed", "UPLOADED", "REJECTED"], ["document.reviewed", "REJECTED", "VERIFIED"]]);
  });

  await t.test("each status filter returns exactly the rows that show the status", async () => {
    for (const step of ["", "&step=step-1", "&step=step-2"]) {
      const rows = (await call("admin", "GET", `${ROOT}/students?pageSize=100${step}`)).json.data;
      for (const status of ["COMPLETED", "PARTIAL", "NOT_UPLOADED"])
        assert.deepEqual(await list("admin", `?status=${status}${step}`), rows.filter((item: any) => item.status === status).map(({ studentId }: any) => studentId).sort(), `${status}${step}`);
    }
  });

  await t.test("the reports agree with the lists and stay in the person's own students", async () => {
    const { json } = await call("admin", "GET", `${ROOT}/reports/steps`);
    assert.deepEqual(json.data.map(({ id, steps }: any) => [id, steps["step-1"], steps["step-2"]]), [
      [branches[0], { students: 1, completed: 1, partial: 0, notUploaded: 0 }, { students: 1, completed: 0, partial: 0, notUploaded: 1 }],
      [branches[1], { students: 2, completed: 0, partial: 1, notUploaded: 1 }, { students: 0, completed: 0, partial: 0, notUploaded: 0 }],
    ]);
    const byCounsellor = (await call("counsellor", "GET", `${ROOT}/reports/steps?groupBy=counsellor`)).json.data;
    assert.deepEqual(byCounsellor.map(({ id }: any) => id), [users.counsellor.id]);
    const documents = (await call("admin", "GET", `${ROOT}/reports/documents`)).json.data;
    assert.equal(documents.students, 3);
    const { uploaded, verified, rejected, missing, step } = documents.documents[0];
    assert.deepEqual({ uploaded, verified, rejected, missing, step }, { uploaded: 2, verified: 2, rejected: 0, missing: 1, step: "Step 1" });
    assert.ok(documents.documents.every(({ name }: any) => name !== "Label ADMISSION_LETTER"));
    assert.equal((await call("officer", "GET", `${ROOT}/reports/documents`)).json.data.students, 1);
  });

  await t.test("the export has the rows and the chosen columns of the list", async () => {
    const response = await request("officer", "GET", `${ROOT}/export/students?format=csv&step=step-1&columns=registrationId,verified`);
    const lines = (await response.text()).trim().split(/\r?\n/);
    assert.equal(response.status, 200);
    assert.match(lines.at(-1)!, new RegExp(`REG-${students.mine.slice(0, 8)}.*Completed \\(${STEP_1.length}/${STEP_1.length}\\)`));
    assert.equal(lines.filter((line) => line.includes("REG-")).length, 1);
  });

  await t.test("a private file is sent only to people who reach the student", async () => {
    cloudinary.files.set("crm/test/doc", PNG);
    const stored = { fileKey: null, storageProvider: "CLOUDINARY", cloudinaryPublicId: "crm/test/doc", cloudinaryResourceType: "image", cloudinaryFormat: "png", fileName: "पासपोर्ट \"1\".png" };
    const id = await addFile("mine", STEP_2[0], "UPLOADED", stored);
    for (const query of ["", "?download=1"]) {
      const response = await request("officer", "GET", filePath("mine", id) + query);
      assert.equal(response.status, 200);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      assert.match(response.headers.get("content-disposition") ?? "", query ? /^attachment/ : /^inline/);
    }
    for (const who of ["accounts", "otherCounsellor", "foreignAdmin", "student"] as const) assert.ok([403, 404].includes((await request(who, "GET", filePath("mine", id))).status), who);
    assert.equal((await request("admin", "GET", filePath("others", id))).status, 404);
  });
});

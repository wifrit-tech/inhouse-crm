import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { DOCUMENT_VERIFICATIONS, LEVEL_DOCUMENTS, levelStatusOf, overallStatusOf, REQUIRED_DOCUMENT_TYPES, RESTRICTED_DOCUMENT_TYPES, studentLevelStatusOf, type DocumentVerification } from "@crm/shared";
import { allow, branches, call, ids, inOrg, listed, orgA, orgB, request, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { documentRouter } from "./routes.js";

const ROOT = "/api/organization/documents";
const READ = "documents:read", MANAGE = "documents:manage", EXPORT = "documents:export", V1 = "documents:verify-1", V2 = "documents:verify-2", HIV = "documents:view-hiv";
const ALL = [READ, MANAGE, EXPORT, V1, V2, HIV];
const HIV_REPORT = "HIV_REPORT", OPTIONAL = "NEET_SCORE_CARD", MARKSHEET = "TEN_MARKSHEET";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Every route, with the permissions that open it: all of the first list, or any one of the second. */
const ROUTES: Record<string, { all?: string[]; any?: string[] }> = {
  "GET /reference-data": { any: [READ, V1, V2] },
  "GET /verification/1": { all: [V1] },
  "GET /verification/2": { all: [V2] },
  "GET /verification/1/students/:studentId": { all: [V1] },
  "GET /verification/2/students/:studentId": { all: [V2] },
  "PATCH /verification/1/:documentId": { all: [V1] },
  "PATCH /verification/2/:documentId": { all: [V2] },
  "GET /reports/verification/1": { all: [READ] },
  "GET /reports/verification/2": { all: [READ] },
  "GET /export/verification-1": { all: [READ, EXPORT] },
  "GET /export/verification-2": { all: [READ, EXPORT] },
  "GET /reports/documents": { all: [READ] },
  "GET /export/documents": { all: [READ, EXPORT] },
  "GET /students": { all: [READ] },
  "GET /export/students": { all: [READ, EXPORT] },
  "GET /students/:studentId": { any: [READ, V1, V2] },
  "GET /students/:studentId/files/:documentId": { any: [READ, V1, V2] },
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

/** The student uploads through the portal, as in real use. */
const upload = (type: string) => {
  const form = new FormData();
  form.set("kind", "UPLOAD");
  form.set("docTypeId", lookups.get(type)!);
  form.set("file", new File([new Uint8Array(PNG)], `${type}.png`, { type: "image/png" }));
  return call("student", "POST", "/api/student/me/documents", form);
};
const uploaded = async (type: string) => {
  const { status, json } = await upload(type);
  assert.equal(status, 201, JSON.stringify(json));
  return json.data.id as string;
};
let version = 0;
/** For students without a login. */
const addFile = async (student: keyof typeof students, type: string, verification: DocumentVerification, extra: Record<string, unknown> = {}) => {
  const id = randomUUID();
  await inOrg(orgA, (tx) =>
    tx.studentDocument.create({
      data: {
        id, organizationId: orgA, studentId: students[student], docTypeId: lookups.get(type)!, kind: "UPLOAD", version: (version += 1) + 100,
        fileKey: "test", fileName: `${type}.png`, mimeType: "image/png", uploadedById: users.student.id, verification, ...extra,
      },
    }),
  );
  return id;
};
const decide = (who: Who, level: 1 | 2, id: string, decision = "APPROVED", remarks?: string) =>
  call(who, "PATCH", `${ROOT}/verification/${level}/${id}`, { decision, ...(remarks === undefined ? {} : { remarks }) });
const ok = async (reply: ReturnType<typeof decide>) => {
  const { status, json } = await reply;
  assert.equal(status, 200, JSON.stringify(json));
};
const refused = async (reply: Promise<{ status: number; json: any }>, status: number, code: string) => {
  const answer = await reply;
  assert.deepEqual([answer.status, answer.json.code ?? answer.json.error], [status, code], JSON.stringify(answer.json));
};
/** The students of a level. */
const level = async (who: Who, number: 1 | 2, query = "", path = "verification") => {
  const { status, json } = await call(who, "GET", `${ROOT}/${path}/${number}?pageSize=100${query}`);
  assert.equal(status, 200, JSON.stringify(json));
  return json as { data: any[]; meta: any };
};
/** The View All page: the documents of one student in a level. */
const documents = async (who: Who, number: 1 | 2, student: keyof typeof students = "mine") => {
  const { status, json } = await call(who, "GET", `${ROOT}/verification/${number}/students/${students[student]}`);
  assert.equal(status, 200, JSON.stringify(json));
  return json.data.documents as any[];
};
const inLevel = async (who: Who, number: 1 | 2, id: string) => (await documents(who, number)).find(({ documentId }) => documentId === id)?.status ?? null;
const waitingFirst = async () => (await documents("admin", 1)).find(({ status }) => status === "PENDING");
/** Where a student stands in a level, or undefined when they are not in the list. */
const stands = async (number: 1 | 2, student: keyof typeof students, query = "", who: Who = "admin") => (await level(who, number, query)).data.find(({ studentId }) => studentId === students[student]);
const clear = (...names: Array<keyof typeof students>) =>
  inOrg(orgA, async (tx) => {
    const studentId = { in: names.map((name) => students[name]) };
    await tx.studentDocumentEvent.deleteMany({ where: { studentId } });
    await tx.studentDocument.deleteMany({ where: { studentId } });
  });
const move = (id: string, verification: DocumentVerification) => inOrg(orgA, (tx) => tx.studentDocument.update({ where: { id }, data: { verification } }));
const file = (id: string) => inOrg<any>(orgA, (tx) => tx.studentDocument.findUnique({ where: { id }, include: { status: true, events: { orderBy: { createdAt: "asc" } } } }));
const row = async (student: keyof typeof students, who: Who = "admin") => (await call(who, "GET", `${ROOT}/students?pageSize=100`)).json.data.find(({ studentId }: any) => studentId === students[student]);
const updates = async () => (await call("student", "GET", "/api/student/me/updates")).json.data as { updates: any[]; unreadCount: number };
const alerts = (who: Who, type: string) => inOrg<any[]>(orgA, (tx) => tx.notification.findMany({ where: { organizationId: orgA, userId: users[who].id, type } }));

test("the shared rules keep the two levels apart", () => {
  for (const status of ["NOT_UPLOADED", "PENDING_V1", "REJECTED_V1"] as const) assert.equal(levelStatusOf(2, status), null, status);
  assert.deepEqual(Object.values(LEVEL_DOCUMENTS[1]).flat().sort(), [...DOCUMENT_VERIFICATIONS].sort());
  assert.equal(REQUIRED_DOCUMENT_TYPES.length, 8);
  assert.ok(RESTRICTED_DOCUMENT_TYPES.every((code) => !REQUIRED_DOCUMENT_TYPES.includes(code)));
  assert.equal(overallStatusOf(["VERIFIED", "VERIFIED"]), "DONE");
  assert.equal(overallStatusOf(["VERIFIED", "PENDING_V2"]), "SECOND_NOT_DONE");
  assert.equal(overallStatusOf(["REJECTED_V2", "NOT_UPLOADED"]), "SECOND_NOT_DONE");
  assert.equal(overallStatusOf(["VERIFIED", "PENDING_V1"]), "FIRST_NOT_DONE");
  assert.equal(overallStatusOf(["VERIFIED", "NOT_UPLOADED"]), "FIRST_NOT_DONE");
  assert.equal(overallStatusOf([]), "FIRST_NOT_DONE");
});

test("the status of a student in a level", () => {
  const status = (level: 1 | 2, pending: number, approved: number, rejected: number, passed = true) => studentLevelStatusOf(level, { pending, approved, rejected }, passed);
  assert.deepEqual([status(1, 3, 0, 0), status(1, 0, 3, 0), status(1, 0, 0, 3)], ["PENDING", "APPROVED", "REJECTED"]);
  for (const [pending, approved, rejected] of [[1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]] as const) assert.equal(status(1, pending, approved, rejected), "PARTIAL");
  // Only Verification 2 waits for the first one, and only when nothing else is left to do there.
  assert.equal(status(1, 0, 3, 0, false), "APPROVED");
  assert.deepEqual([status(2, 0, 3, 0, false), status(2, 0, 3, 0)], ["AWAITING_V1", "APPROVED"]);
  assert.deepEqual([status(2, 1, 0, 0, false), status(2, 0, 0, 1, false), status(2, 1, 2, 0, false)], ["PENDING", "REJECTED", "PARTIAL"]);
});

test("Document verification", async (t) => {
  const cloudinary = useFakeCloudinary(t);
  await inOrg(orgA, async (tx) => {
    const add = async (category: string, codes: readonly string[]) => {
      for (const [sortOrder, code] of codes.entries()) {
        lookups.set(code, randomUUID());
        await tx.lookupValue.create({ data: { id: lookups.get(code), organizationId: orgA, category, code, label: `Label ${code}`, sortOrder } });
      }
    };
    await add("student_document_type", [HIV_REPORT, OPTIONAL, ...REQUIRED_DOCUMENT_TYPES, "ADMISSION_LETTER"]);
    await add("student_document_status", ["UPLOADED", "UNDER_REVIEW", "VERIFIED", "REJECTED"]);
    await tx.student.update({ where: { id: students.mine }, data: { userId: users.student.id } });
    const { leadId } = await tx.student.findUniqueOrThrow({ where: { id: students.mine } });
    await tx.lead.update({ where: { id: leadId }, data: { course: "MBBS, Russia" } });
  });
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, (tx) =>
      tx.roleGrant.createMany({ data: ALL.map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })) }),
    );
  t.after(() => inOrg(orgA, async (tx) => {
    await tx.branchUser.deleteMany({ where: { organizationId: orgA } });
    await tx.batchStudent.deleteMany({ where: { organizationId: orgA } });
    await tx.batch.deleteMany({ where: { organizationId: orgA } });
  }));

  await t.test("the table above has every route of the module", () => {
    const routes = (documentRouter as any).stack.flatMap(({ route }: any) => (route ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`) : []));
    assert.deepEqual(routes.sort(), [...allRoutes].sort());
  });

  await t.test("the Admin has everything, and one permission alone opens exactly its own work", async () => {
    assert.deepEqual(await opened("admin"), allRoutes);
    for (const who of ["accounts", "counsellor", "officer"] as const) {
      assert.deepEqual(await opened(who), [], who);
      for (const held of [[READ], [V1], [V2], [EXPORT], [MANAGE], [HIV], [READ, EXPORT], [V1, V2]]) {
        await setPermissions(who, ...held);
        const expected = allRoutes.filter((route) => {
          const { all, any } = ROUTES[route]!;
          return all ? all.every((permission) => held.includes(permission)) : any!.some((permission) => held.includes(permission));
        });
        assert.deepEqual(await opened(who), expected, `${who} with ${held.join(" and ")}`);
      }
      await setPermissions(who);
    }
  });

  await t.test("a SAAS workspace and students are refused even with every permission", async () => {
    assert.deepEqual(await opened("admin", { "x-test-workspace": "SAAS" }), []);
    await setPermissions("student", ...ALL);
    assert.deepEqual(await opened("student"), []);
    await setPermissions("student");
  });

  await t.test("each type goes through Verification 1 before Verification 2, on its own", async () => {
    // Required, optional and restricted documents follow the same order.
    for (const type of [MARKSHEET, OPTIONAL, HIV_REPORT]) {
      const other = await uploaded(type === MARKSHEET ? "AADHAAR_FRONT" : type === OPTIONAL ? "AADHAAR_BACK" : "PASSPORT_FRONT");
      const id = await uploaded(type);
      assert.deepEqual([await inLevel("admin", 1, id), await inLevel("admin", 2, id)], ["PENDING", null], type);
      await refused(decide("admin", 2, id), 409, "FIRST_VERIFICATION_NEEDED");
      await refused(decide("admin", 2, id, "REJECTED", "Not clear"), 409, "FIRST_VERIFICATION_NEEDED");
      assert.equal((await file(id)).verification, "PENDING_V1");

      await ok(decide("admin", 1, id));
      assert.deepEqual([await inLevel("admin", 1, id), await inLevel("admin", 2, id)], ["APPROVED", "PENDING"], type);
      assert.deepEqual([await inLevel("admin", 1, other), await inLevel("admin", 2, other)], ["PENDING", null], "the other document did not move");
      await refused(decide("admin", 1, id), 409, "ALREADY_DECIDED");
      assert.equal((await upload(type)).status, 409, "a document that is being checked stays");

      // Rejected at level 2, then a new file starts again at level 1.
      await ok(decide("admin", 2, id, "REJECTED", "Too dark"));
      assert.equal(await inLevel("admin", 2, id), "REJECTED");
      await refused(decide("admin", 2, id), 409, "ALREADY_DECIDED");
      const second = await uploaded(type);
      assert.deepEqual([await inLevel("admin", 1, second), await inLevel("admin", 2, second), await inLevel("admin", 2, id)], ["PENDING", null, null], type);
      await refused(decide("admin", 1, id), 409, "DOCUMENT_REPLACED");
      await refused(decide("admin", 2, second), 409, "FIRST_VERIFICATION_NEEDED");

      // Rejected at level 1 never reaches level 2.
      await ok(decide("admin", 1, second, "REJECTED", "Wrong page"));
      assert.deepEqual([await inLevel("admin", 1, second), await inLevel("admin", 2, second)], ["REJECTED", null], type);
      await refused(decide("admin", 2, second), 409, "FIRST_VERIFICATION_NEEDED");
      const third = await uploaded(type);
      await ok(decide("admin", 1, third));
      await ok(decide("admin", 2, third));
      assert.deepEqual([(await file(third)).verification, (await file(third)).version, (await file(third)).status.code], ["VERIFIED", 3, "VERIFIED"]);
      assert.equal((await upload(type)).status, 409, "a verified document stays");
      assert.equal((await file(id)).fileName, `${type}.png`, "the old file is kept");
    }
  });

  await t.test("a rejection needs a reason, and unknown fields are refused", async () => {
    const id = (await waitingFirst()).documentId;
    for (const body of [{ decision: "REJECTED" }, { decision: "REJECTED", remarks: "  " }, { decision: "VERIFIED" }, { decision: "APPROVED", organizationId: orgB }, {}])
      assert.equal((await call("admin", "PATCH", `${ROOT}/verification/1/${id}`, body)).status, 400, JSON.stringify(body));
    assert.equal((await file(id)).verification, "PENDING_V1");
  });

  await t.test("two people or two uploads at the same moment: only the first counts", async () => {
    const id = await uploaded("PASSPORT_BACK");
    const statuses = (await Promise.all([decide("admin", 1, id), decide("admin", 1, id, "REJECTED", "No")])).map(({ status }) => status);
    assert.deepEqual(statuses.sort(), [200, 409]);
    assert.equal((await file(id)).events.filter(({ level: number }: any) => number === 1).length, 1);
    const both = (await Promise.all([upload("TWELFTH_MARKSHEET"), upload("TWELFTH_MARKSHEET")])).map(({ status }) => status);
    assert.deepEqual(both.sort(), [201, 409]);
  });

  await t.test("the history keeps every version with names, times and reasons, and the database refuses changes", async () => {
    const { json } = await call("admin", "GET", `${ROOT}/students/${students.mine}`);
    const { document } = json.data.required.find(({ typeId }: any) => typeId === lookups.get(MARKSHEET));
    assert.deepEqual(document.older.map((item: any) => [item.version, item.verification]), [[2, "REJECTED_V1"], [1, "REJECTED_V2"]]);
    assert.deepEqual(document.older[1].events.map((event: any) => [event.action, event.level, event.remarks, event.by]), [
      ["UPLOADED", null, null, "student"], ["APPROVED", 1, null, "admin"], ["REJECTED", 2, "Too dark", "admin"],
    ]);
    assert.ok(document.events.every(({ at }: any) => !Number.isNaN(Date.parse(at))));
    assert.doesNotMatch(JSON.stringify(json), /fileKey|cloudinary|checksum/i);
  });

  await t.test("only people with the level's permission and the student in reach can decide", async () => {
    const first = (await waitingFirst()).documentId;
    await setBranches("officer", branches[0]);
    await setBranches("accounts", branches[1]);
    await setPermissions("officer", V2);
    assert.equal((await decide("officer", 1, first)).status, 403);
    await setPermissions("officer", READ, MANAGE, EXPORT);
    for (const number of [1, 2] as const) assert.equal((await decide("officer", number, first)).status, 403, `level ${number}`);
    await setPermissions("accounts", V1, V2);
    await setPermissions("otherCounsellor", V1, V2);
    for (const who of ["accounts", "otherCounsellor", "foreignAdmin"] as const) assert.equal((await decide(who, 1, first)).status, 404, who);
    assert.equal((await file(first)).verification, "PENDING_V1");
    // The same person may decide both levels.
    await setPermissions("counsellor", V1, V2);
    await ok(decide("counsellor", 1, first));
    await ok(decide("counsellor", 2, first));
    const audit = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { recordId: first }, orderBy: { createdAt: "asc" } }));
    assert.deepEqual(audit.map(({ action, metadata }: any) => [action, metadata.level, metadata.from, metadata.to]), [
      ["document.approved", 1, "PENDING_V1", "PENDING_V2"], ["document.approved", 2, "PENDING_V2", "VERIFIED"],
    ]);
  });

  await t.test("a verifier of level 2 alone never sees what is still at level 1", async () => {
    await setPermissions("officer", V2);
    const waiting = await waitingFirst(), passed = (await documents("admin", 2))[0];
    const { json } = await call("officer", "GET", `${ROOT}/students/${students.mine}`);
    assert.equal(json.data.overall, null);
    assert.ok((await documents("officer", 2)).every(({ documentId }) => documentId !== waiting.documentId));
    assert.equal((await call("officer", "GET", `${ROOT}/verification/1/students/${students.mine}`)).status, 403);
    assert.ok(!JSON.stringify(json).includes(waiting.documentId));
    assert.equal((await request("officer", "GET", `${ROOT}/students/${students.mine}/files/${waiting.documentId}`)).status, 404);
    assert.equal((await request("officer", "GET", `${ROOT}/students/${students.mine}/files/${passed.documentId}`)).status, 200);
  });

  await t.test("without its permission an HIV Report is hidden everywhere, and nobody else can decide it", async () => {
    const id = (await documents("admin", 2)).find(({ document }) => document.includes(HIV_REPORT)).documentId;
    const reading = [
      `${ROOT}/reference-data`, `${ROOT}/verification/1/students/${students.mine}`, `${ROOT}/verification/2/students/${students.mine}`,
      `${ROOT}/reports/documents`, `${ROOT}/students?pageSize=100`, `${ROOT}/students/${students.mine}`, `/api/organization/students/${students.mine}`,
    ];
    const exports = ["documents", "students"].map((name) => `${ROOT}/export/${name}?format=csv`);
    const read = async () => Promise.all([...reading, ...exports].map(async (path) => {
      const response = await request("counsellor", "GET", path);
      assert.equal(response.status, 200, path);
      return response.text();
    }));
    const others = [READ, EXPORT, V1, V2, MANAGE, "students:read", "students:write"];
    await setPermissions("counsellor", ...others);
    const fileUrls = [`${ROOT}/students/${students.mine}/files/${id}`, `/api/organization/students/${students.mine}/documents/${id}/file`];
    for (const text of await read()) assert.ok(!text.includes("HIV") && !text.includes(lookups.get(HIV_REPORT)!) && !text.includes(id));
    for (const path of fileUrls) assert.equal((await request("counsellor", "GET", path)).status, 404, path);
    const waiting = await addFile("others", HIV_REPORT, "PENDING_V1");
    await setPermissions("otherCounsellor", ...others);
    await refused(decide("otherCounsellor", 1, waiting), 404, "NOT_FOUND");
    for (const number of [1, 2] as const) {
      const all = await stands(number, "mine");
      for (const path of ["verification", "reports/verification"])
        assert.equal((await level("counsellor", number, "", path)).data[0].total, all.total - 1, "the numbers leave it out too");
      assert.equal((await level("counsellor", number, `&typeIds=${lookups.get(HIV_REPORT)}`)).data.length, 0);
    }

    await setPermissions("counsellor", ...others, HIV);
    for (const [i, text] of (await read()).entries()) assert.ok(text.includes("HIV") || text.includes(lookups.get(HIV_REPORT)!), [...reading, ...exports][i]);
    for (const path of fileUrls) assert.equal((await request("counsellor", "GET", path)).status, 200, path);
    await setPermissions("otherCounsellor", V1, HIV);
    await ok(decide("otherCounsellor", 1, waiting, "REJECTED", "Private reason"));
    const audit = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { recordId: waiting } }));
    assert.ok(audit.length === 1 && !JSON.stringify(audit).includes("Private reason"));
  });

  await t.test("the student sees each step, and a rejection leads to the new upload until it is done", async () => {
    const before = await updates();
    await call("student", "POST", "/api/student/me/updates/seen", { through: before.updates[0].createdAt });
    assert.equal((await updates()).unreadCount, 0);
    const id = await uploaded("PHOTO_FOR_PASSPORT");
    await ok(decide("admin", 1, id, "APPROVED", "Staff note"));
    await ok(decide("admin", 2, id, "REJECTED", "Wrong size"));
    const { updates: list, unreadCount } = await updates();
    assert.equal(unreadCount, 3);
    assert.deepEqual(list.slice(0, 3).map(({ title }) => title), ["Label PHOTO_FOR_PASSPORT rejected in Verification 2", "Label PHOTO_FOR_PASSPORT approved in Verification 1", "Label PHOTO_FOR_PASSPORT uploaded"]);
    assert.deepEqual([list[0].description, list[0].link], ["Reason: Wrong size", `/student-portal/file-upload?document=${lookups.get("PHOTO_FOR_PASSPORT")}`]);
    assert.ok(!JSON.stringify(list).includes("Staff note"));
    await uploaded("PHOTO_FOR_PASSPORT");
    assert.equal((await updates()).updates.find(({ title }) => title.includes("PHOTO_FOR_PASSPORT rejected")).link, undefined);
  });

  await t.test("overall status and the final message follow the required documents only", async () => {
    // The optional NEET Score Card is already verified, and changes nothing here.
    for (const type of REQUIRED_DOCUMENT_TYPES) {
      const current = await inOrg<any>(orgA, (tx) => tx.studentDocument.findFirst({ where: { studentId: students.mine, docTypeId: lookups.get(type), replacedAt: null } }));
      if (current && !current.verification.startsWith("REJECTED")) continue;
      await uploaded(type);
    }
    assert.equal((await row("mine")).overall === "DONE", false);
    const open = async () => (await inOrg<any[]>(orgA, (tx) => tx.studentDocument.findMany({ where: { studentId: students.mine, replacedAt: null, docTypeId: { in: REQUIRED_DOCUMENT_TYPES.map((code) => lookups.get(code)!) }, NOT: { verification: "VERIFIED" } } })));
    for (const document of await open()) if (document.verification === "PENDING_V1") await ok(decide("admin", 1, document.id));
    assert.equal((await row("mine")).overall, "SECOND_NOT_DONE");
    const rest = await open();
    assert.equal((await alerts("student", "documents.verification_done")).length, 0);
    // The last approvals arrive together, and the message is still sent once.
    for (const { status } of await Promise.all(rest.map(({ id }) => decide("admin", 2, id)))) assert.equal(status, 200);
    assert.equal((await row("mine")).overall, "DONE");
    assert.equal((await alerts("student", "documents.verification_done")).length, 1);
    assert.equal((await updates()).updates.filter(({ title }) => title === "Document Verification Done").length, 1);
    assert.equal((await row("others")).overall, "FIRST_NOT_DONE");
  });

  await t.test("verifiers are told once per student and level, and only those who can act", async () => {
    await inOrg(orgA, (tx) => tx.notification.deleteMany({ where: { organizationId: orgA } }));
    // Accounts works in another branch, the other counsellor has other students, and the officer has only level 2.
    await setPermissions("counsellor", V1);
    await setPermissions("otherCounsellor", V1);
    await setPermissions("accounts", V1);
    await setPermissions("officer", V2);
    const free = await uploaded("ADMISSION_LETTER");
    await inOrg(orgA, async (tx) => { await tx.studentDocumentEvent.deleteMany({ where: { document: { docTypeId: lookups.get(OPTIONAL) } } }); await tx.studentDocument.deleteMany({ where: { docTypeId: lookups.get(OPTIONAL) } }); });
    await uploaded(OPTIONAL);
    for (const who of ["admin", "counsellor"] as const) assert.equal((await alerts(who, "documents.waiting_1")).length, 1, who);
    for (const who of ["otherCounsellor", "accounts", "officer", "foreignAdmin"] as const) assert.equal((await alerts(who, "documents.waiting_1")).length, 0, who);
    await ok(decide("counsellor", 1, free));
    assert.deepEqual([(await alerts("officer", "documents.waiting_2")).length, (await alerts("counsellor", "documents.waiting_2")).length], [1, 0]);
    // The counsellor hears about a rejection, but not of an HIV Report they may not see.
    await ok(decide("officer", 2, free, "REJECTED", "Unreadable"));
    assert.equal((await alerts("counsellor", "documents.rejected")).length, 1);
    await inOrg(orgA, async (tx) => { await tx.studentDocumentEvent.deleteMany({ where: { document: { docTypeId: lookups.get(HIV_REPORT), studentId: students.mine } } }); await tx.studentDocument.deleteMany({ where: { docTypeId: lookups.get(HIV_REPORT), studentId: students.mine } }); await tx.notification.deleteMany({ where: { organizationId: orgA } }); });
    const report = await uploaded(HIV_REPORT);
    assert.deepEqual([(await alerts("admin", "documents.waiting_1")).length, (await alerts("counsellor", "documents.waiting_1")).length], [1, 0]);
    assert.ok(!JSON.stringify(await alerts("admin", "documents.waiting_1")).includes("HIV"));
    await ok(decide("admin", 1, report, "REJECTED", "Old report"));
    assert.equal((await alerts("counsellor", "documents.rejected")).length, 0);
  });

  await t.test("filters work on the server and never reach beyond the person's own students", async () => {
    const batchId = randomUUID();
    await inOrg(orgA, async (tx) => {
      await tx.batch.create({ data: { id: batchId, organizationId: orgA, name: "Batch X", departureDate: new Date("2026-12-01") } });
      await tx.batchStudent.create({ data: { id: randomUUID(), organizationId: orgA, batchId, studentId: students.others } });
    });
    await addFile("others", MARKSHEET, "PENDING_V2", { createdAt: new Date("2026-08-01T19:00:00Z") });
    await addFile("direct", MARKSHEET, "REJECTED_V1");
    const list = (query: string, who: Who = "admin") => listed(who, `${ROOT}/students?${query}`);
    const courses = encodeURIComponent(JSON.stringify(["MBBS, Russia"]));
    assert.deepEqual(await list(""), ids("mine", "others", "direct"));
    assert.deepEqual(await list(`courses=${courses}`), ids("mine"));
    assert.deepEqual(await list(`batchIds=${batchId}`), ids("others"));
    assert.deepEqual(await list(`branchIds=${branches[1]}`), ids("others", "direct"));
    assert.deepEqual(await list("search=father%20mine"), ids("mine"));
    assert.deepEqual(await list("from=2026-07-20&to=2026-07-20"), ids("mine"), "days are counted in India");
    assert.deepEqual(await list(`typeIds=${lookups.get(MARKSHEET)}&documentStatus=PENDING`), ids("others"));
    assert.deepEqual(await list(`typeIds=${lookups.get(MARKSHEET)}&documentStatus=REJECTED`), ids("direct"));
    assert.deepEqual(await list(`typeIds=${lookups.get("AADHAAR_FRONT")}&documentStatus=NOT_UPLOADED`), ids("others", "direct"));
    const rows = (await call("admin", "GET", `${ROOT}/students?pageSize=100&sort=overall`)).json.data;
    for (const overall of ["DONE", "SECOND_NOT_DONE", "FIRST_NOT_DONE"])
      assert.deepEqual(await list(`overall=${overall}`), rows.filter((item: any) => item.overall === overall).map(({ studentId }: any) => studentId).sort(), overall);
    assert.deepEqual((await level("admin", 2, "&from=2026-08-02&to=2026-08-02")).data.map(({ studentId }) => studentId), [students.others]);
    assert.equal((await level("admin", 2, "&from=2026-08-01&to=2026-08-01")).data.length, 0);

    await setPermissions("accounts", READ, V1);
    assert.deepEqual(await list("", "accounts"), ids("others", "direct"));
    assert.deepEqual(await list(`branchIds=${branches[0]}`, "accounts"), []);
    assert.deepEqual((await call("accounts", "GET", `${ROOT}/reference-data`)).json.data.courses, []);
    await setPermissions("counsellor", READ);
    assert.deepEqual(await list("", "counsellor"), ids("mine"));
    assert.deepEqual(await list("", "foreignAdmin"), []);
    assert.equal((await call("admin", "GET", `${ROOT}/students/${students.cancelled}`)).status, 404);
    for (const query of ["overall=X", "organizationId=x", "page=0", "pageSize=101", "courses=MBBS", "from=yesterday"])
      assert.equal((await call("admin", "GET", `${ROOT}/students?${query}`)).status, 400, query);
  });

  await t.test("reports, lists and exports agree", async () => {
    const types = (await call("admin", "GET", `${ROOT}/reports/documents`)).json.data;
    const rows = (await call("admin", "GET", `${ROOT}/students?pageSize=100`)).json.data;
    assert.equal(types.students, 3);
    for (const { typeId, name, counts } of types.documents)
      for (const [status, value] of Object.entries(counts))
        assert.equal(value, rows.filter((item: any) => item.documents[typeId] === status).length, `${name} ${status}`);
    for (const number of [1, 2] as const) {
      const report = await level("admin", number, "", "reports/verification");
      const { counts } = report.meta;
      assert.deepEqual((await level("admin", number)).data, report.data);
      assert.equal(report.data.length, counts.ALL);
      assert.equal(new Set(report.data.map(({ studentId }) => studentId)).size, report.data.length, "each student once");
      for (const tab of number === 1 ? ["PENDING", "APPROVED", "REJECTED"] : ["PENDING", "APPROVED", "REJECTED", "AWAITING_V1"])
        assert.equal((await level("admin", number, `&status=${tab}`)).data.length, counts[tab], tab);
      assert.equal(report.data.filter(({ status }) => status === "APPROVED").length, counts.APPROVED);
      const csv = await (await request("admin", "GET", `${ROOT}/export/verification-${number}?format=csv`)).text();
      const lines = csv.split(/\r?\n/).filter((line) => line.includes("REG-"));
      assert.equal(lines.length, report.data.length);
      assert.match(csv, /Branch.*Counsellor.*Documents.*Status/);
      for (const item of report.data) {
        const line = lines.find((text) => text.includes(item.registrationId))!;
        assert.ok(line.includes(`${item.reviewed} of ${item.total} reviewed`) && line.includes(item.counsellor ?? ""), line);
      }
      assert.ok(lines.some((line) => line.includes("otherCounsellor")));
    }
    for (const name of ["verification-1", "verification-2", "documents", "students"])
      for (const format of ["xlsx", "pdf"]) {
        const response = await request("admin", "GET", `${ROOT}/export/${name}?format=${format}`);
        assert.equal(response.status, 200, `${name} ${format}`);
        assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 2).toString(), format === "pdf" ? "%P" : "PK");
      }
  });

  await t.test("a private file is sent only to people who reach the student", async () => {
    cloudinary.files.set("crm/test/doc", PNG);
    const stored = { fileKey: null, storageProvider: "CLOUDINARY", cloudinaryPublicId: "crm/test/doc", cloudinaryResourceType: "image", cloudinaryFormat: "png", fileName: "पासपोर्ट \"1\".png" };
    const id = await addFile("others", "PASSPORT_FRONT", "PENDING_V1", stored);
    const path = `${ROOT}/students/${students.others}/files/${id}`;
    for (const query of ["", "?download=1"]) {
      const response = await request("accounts", "GET", path + query);
      assert.equal(response.status, 200);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      assert.match(response.headers.get("content-disposition") ?? "", query ? /^attachment/ : /^inline/);
    }
    for (const who of ["counsellor", "officer", "foreignAdmin", "student"] as const) assert.ok([403, 404].includes((await request(who, "GET", path)).status), who);
    assert.equal((await request("admin", "GET", `${ROOT}/students/${students.mine}/files/${id}`)).status, 404);
  });

  await t.test("a student has one row, and every upload and decision changes it", async () => {
    await clear("direct");
    const at = (day: number) => ({ createdAt: new Date(`2026-08-${day}T06:00:00Z`) });
    const first = await addFile("direct", MARKSHEET, "PENDING_V1", at(10)), second = await addFile("direct", OPTIONAL, "PENDING_V1", at(12));
    const check = async (status: string, reviewed: number, total: number, day: number) => {
      const rows = (await level("admin", 1)).data.filter(({ studentId }) => studentId === students.direct);
      assert.deepEqual(rows.map((item) => [item.status, item.reviewed, item.total, item.uploadedAt]), [[status, reviewed, total, at(day).createdAt.toISOString()]]);
    };
    await check("PENDING", 0, 2, 10);
    await ok(decide("admin", 1, first));
    await check("PARTIAL", 1, 2, 12);
    await ok(decide("admin", 1, second, "REJECTED", "Not clear"));
    await check("PARTIAL", 2, 2, 12);
    await move(second, "PENDING_V2");
    await check("APPROVED", 2, 2, 12);
    // A new document of an approved student, then its new version after a rejection.
    const third = await addFile("direct", "PASSPORT_BACK", "PENDING_V1", at(14));
    await check("PARTIAL", 2, 3, 14);
    await ok(decide("admin", 1, third, "REJECTED", "Not clear"));
    await inOrg(orgA, (tx) => tx.studentDocument.update({ where: { id: third }, data: { replacedAt: new Date() } }));
    await addFile("direct", "PASSPORT_BACK", "PENDING_V1", at(16));
    await check("PARTIAL", 2, 3, 16);
    await clear("direct");
    await addFile("direct", MARKSHEET, "REJECTED_V1", at(10));
    await check("REJECTED", 1, 1, 10);
  });

  await t.test("Verification 2 is Approved only when every required document passed Verification 1", async () => {
    await clear("direct");
    const files = new Map<string, string>();
    for (const type of REQUIRED_DOCUMENT_TYPES) files.set(type, await addFile("direct", type, "VERIFIED"));
    const tabs = async () => {
      const found = [];
      for (const tab of ["PENDING", "APPROVED", "REJECTED", "AWAITING_V1"]) if (await stands(2, "direct", `&status=${tab}`)) found.push(tab);
      return found;
    };
    const check = async (status: string, approved: number, ...shownIn: string[]) => {
      const item = await stands(2, "direct");
      assert.deepEqual([item.status, item.approved], [status, approved]);
      assert.deepEqual(await tabs(), shownIn);
    };
    await check("APPROVED", 8, "APPROVED");
    const passport = files.get("PASSPORT_FRONT")!;
    for (const waiting of ["PENDING_V1", "REJECTED_V1"] as const) {
      await move(passport, waiting);
      await check("AWAITING_V1", 7, "AWAITING_V1");
    }
    const csv = await (await request("admin", "GET", `${ROOT}/export/verification-2?format=csv&status=AWAITING_V1`)).text();
    assert.match(csv, /Awaiting Verification 1 \(7 approved in Verification 2\)/);
    await inOrg(orgA, async (tx) => { await tx.studentDocumentEvent.deleteMany({ where: { documentId: passport } }); await tx.studentDocument.delete({ where: { id: passport } }); });
    await check("AWAITING_V1", 7, "AWAITING_V1");
    await addFile("direct", "PASSPORT_FRONT", "PENDING_V2");
    await check("PARTIAL", 7, "PENDING");
    await inOrg(orgA, (tx) => tx.studentDocument.updateMany({ where: { studentId: students.direct }, data: { verification: "VERIFIED" } }));
    await addFile("direct", OPTIONAL, "PENDING_V1");
    await check("APPROVED", 8, "APPROVED");
    assert.equal((await call("admin", "GET", `${ROOT}/verification/1?status=AWAITING_V1`)).status, 400, "Verification 1 has no such button");
  });

  await t.test("a button, a document type and the dates must fit the same document", async () => {
    await clear("direct");
    await addFile("direct", "PASSPORT_FRONT", "PENDING_V2", { createdAt: new Date("2026-08-05T06:00:00Z") });
    await addFile("direct", MARKSHEET, "PENDING_V1", { createdAt: new Date("2026-09-05T06:00:00Z") });
    await addFile("direct", OPTIONAL, "REJECTED_V1", { createdAt: new Date("2026-10-05T06:00:00Z") });
    const type = (...codes: string[]) => `&typeIds=${codes.map((code) => lookups.get(code)).join(",")}`;
    const day = (month: string) => `&from=2026-${month}-05&to=2026-${month}-05`;
    const passport = type("PASSPORT_FRONT"), marksheet = type(MARKSHEET);
    for (const [query, shown] of [
      ["", true], [passport, true], [type("AADHAAR_BACK"), false],
      [`&status=PENDING${passport}`, false], [`&status=PENDING${marksheet}`, true], [`&status=PENDING${type("PASSPORT_FRONT", MARKSHEET)}`, true],
      [`&status=REJECTED${marksheet}`, false], [`&status=REJECTED${type(OPTIONAL)}`, true],
      ["&status=APPROVED", false], [`&status=APPROVED${passport}`, true], [`&status=APPROVED${marksheet}`, false],
      [day("08"), true], [day("07"), false], [passport + day("09"), false],
      [`&status=PENDING${day("08")}`, false], [`&status=PENDING${day("09")}`, true], [`&status=APPROVED${passport}${day("09")}`, false],
    ] as const) {
      const found = await stands(1, "direct", query);
      assert.equal(Boolean(found), shown, query);
      // The status and the numbers are those of all documents, whatever the filters.
      if (found) assert.deepEqual([found.status, found.reviewed, found.total], ["PARTIAL", 2, 3], query);
    }
    const { data, meta } = await level("admin", 1, `&status=PENDING${passport}`);
    assert.deepEqual([data.length, meta.total], [meta.counts.PENDING, meta.counts.PENDING]);
  });

  await t.test("pages hold students, the longest waiting first and those with nothing waiting last", async () => {
    await clear("mine", "others", "direct");
    for (const type of [MARKSHEET, OPTIONAL, "PASSPORT_BACK"]) {
      await addFile("others", type, "PENDING_V1", { createdAt: new Date("2026-08-02T06:00:00Z") });
      await addFile("direct", type, "PENDING_V1", { createdAt: new Date("2026-08-01T06:00:00Z") });
      await addFile("mine", type, "VERIFIED", { createdAt: new Date("2026-07-01T06:00:00Z") });
    }
    const pages = [];
    for (const page of [1, 2, 3, 4]) {
      const { json } = await call("admin", "GET", `${ROOT}/verification/1?pageSize=1&page=${page}`);
      assert.equal(json.meta.total, 3);
      pages.push(json.data.map(({ studentId }: any) => studentId));
    }
    assert.deepEqual(pages, [[students.direct], [students.others], [students.mine], []]);
    const sorted = (await level("admin", 1, "&sort=counsellor")).data.map(({ counsellor }) => counsellor);
    assert.deepEqual(sorted, ["counsellor", "otherCounsellor", null]);
  });

  await t.test("View All needs the permission of its level and a student in reach", async () => {
    const open = async (who: Who, number: 1 | 2, student: keyof typeof students) => (await call(who, "GET", `${ROOT}/verification/${number}/students/${students[student]}`)).status;
    await setPermissions("accounts", READ, EXPORT, HIV);
    assert.deepEqual([await open("accounts", 1, "others"), await open("accounts", 2, "others")], [403, 403], "the report alone does not open it");
    await setPermissions("accounts", V1);
    assert.deepEqual([await open("accounts", 1, "others"), await open("accounts", 2, "others"), await open("accounts", 1, "mine")], [200, 403, 404]);
    await setPermissions("accounts", V2);
    assert.deepEqual([await open("accounts", 1, "others"), await open("accounts", 2, "others")], [403, 200]);
    await setPermissions("counsellor", V1);
    assert.deepEqual([await open("counsellor", 1, "mine"), await open("counsellor", 1, "others")], [200, 404]);
    assert.deepEqual([await open("admin", 1, "cancelled"), await open("foreignAdmin", 1, "mine"), await open("student", 1, "mine")], [404, 404, 403]);
    const { json } = await call("admin", "GET", `${ROOT}/verification/2/students/${students.others}`);
    assert.deepEqual([json.data.summary, json.data.documents], [null, []], "nothing has reached Verification 2");
    assert.doesNotMatch(JSON.stringify(await documents("admin", 1)), /fileKey|cloudinary|checksum/i);
  });
});

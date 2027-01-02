import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { HARD_COPY_DOCUMENTS, istDay } from "@crm/shared";
import { prisma } from "../../lib/prisma.js";
import { call, ids, inOrg, orgA, students, users } from "../consultancy/consultancy-test-setup.js";
import { detail, list as hardCopies, ok, receive, refused, ROOT as HARD_COPY, shown as hardCopyIds, withUs } from "../hard-copies/hard-copies-test-setup.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { sha256 } from "./save.js";
import { addPaper, clearAll, form, give, handIn, handovers, papers, PARENT_SIGNATURE, png, prepareHandovers, receipt, ROOT, STUDENT_SIGNATURE } from "./handover-test-setup.js";

test("Document Handover: giving papers back", async (t) => {
  await prepareHandovers(t);
  const storage = useFakeCloudinary(t);
  const listed = async (query = "") => (await call("admin", "GET", `${ROOT}?pageSize=100${query}`)).json;
  const shown = async (query = "") => (await listed(query)).data.map(({ studentId }: any) => studentId).sort();
  const history = async (query = "") => (await call("admin", "GET", `${ROOT}/history?pageSize=100${query}`)).json.data as any[];

  await t.test("the list has every student with a paper in the office, cancelled ones too", async () => {
    assert.deepEqual(await shown(), []);
    await handIn("mine", "PASSPORT", "AADHAAR", "TEN_MARKSHEET");
    await ok(receive("direct", ["AADHAAR"], { rackCollegeId: null }));
    await addPaper("cancelled", "PASSPORT");
    assert.deepEqual(await shown(), ids("mine", "direct", "cancelled"));
    const row = (await listed("&search=Student%20mine")).data[0];
    assert.deepEqual([row.received, row.rack, row.lastReceivedOn, row.fatherName, row.cancelled], [3, "Samara University", istDay(new Date()), "Father mine", false]);
    const { racks } = await ok(call("admin", "GET", `${ROOT}/reference-data`));
    assert.deepEqual(await shown(`&rackIds=${racks[0].id}`), ids("mine"));
    assert.equal((await call("admin", "GET", `${ROOT}?ownerId=x`)).status, 400);
  });

  await t.test("the popup has only the papers that are with us", async () => {
    const data = await ok(call("admin", "GET", `${ROOT}/students/${students.mine}`));
    assert.deepEqual(data.papers.map(({ document }: any) => document).sort(), ["AADHAAR", "PASSPORT", "TEN_MARKSHEET"]);
    assert.deepEqual([data.student.fullName, data.student.fatherName, data.rack], ["Student mine", "Father mine", "Samara University"]);
  });

  await t.test("every rule is checked again by the API, and nothing is saved or left in the storage", async () => {
    const all = (await papers("mine")).map(({ receiptId }) => receiptId), other = (await papers("direct"))[0]!.receiptId;
    for (const [changes, status, code] of [
      [{ studentSignature: null }, 400, "SIGNATURE_REQUIRED"],
      [{ parentSignature: null }, 400, "SIGNATURE_REQUIRED"],
      [{ parentSignature: png({ from: 0, to: 0 }) }, 400, "SIGNATURE_EMPTY"],
      [{ studentSignature: Buffer.from("%PDF-1.4 not a signature, but long enough for a header of a picture") }, 415, "INVALID_SIGNATURE"],
      [{ studentSignature: Buffer.alloc(201 * 1024) }, 413, "FILE_TOO_LARGE"],
      [{ parentName: " " }, 400, "VALIDATION_ERROR"],
      [{ parentName: null }, 400, "VALIDATION_ERROR"],
      [{ parentName: "रमेश" }, 400, "VALIDATION_ERROR"],
      [{ parentRelation: "GUARDIAN" }, 400, "VALIDATION_ERROR"],
      [{ parentRelation: null }, 400, "VALIDATION_ERROR"],
      [{ requestId: "1" }, 400, "VALIDATION_ERROR"],
      [{ receiptIds: "" }, 400, "VALIDATION_ERROR"],
      [{ receiptIds: all.slice(1).join(",") }, 409, "DOCUMENTS_CHANGED"],
      [{ receiptIds: [...all.slice(1), other].join(",") }, 409, "DOCUMENTS_CHANGED"],
      [{ receiptIds: [...all, other].join(",") }, 409, "DOCUMENTS_CHANGED"],
    ] as const)
      await refused(give("mine", changes), status, code);
    await refused(call("admin", "POST", `${ROOT}/students/${students.mine}`, { requestId: randomUUID() }), 400, "VALIDATION_ERROR");
    assert.equal((await withUs("mine")).length, 3);
    assert.deepEqual([(await handovers("mine")).length, storage.files.size], [0, 0]);
  });

  await t.test("a failed upload or a failed save leaves nothing behind", async () => {
    storage.failUploads = true;
    await refused(give("mine"), 502, "STORAGE_UPLOAD_FAILED");
    storage.failUploads = false;
    // The papers change while the signatures are being uploaded.
    const body = await form("mine");
    storage.duringUpload = async () => {
      storage.duringUpload = undefined;
      await ok(receive("mine", ["TWELFTH_MARKSHEET"]));
    };
    await refused(call("admin", "POST", `${ROOT}/students/${students.mine}`, body), 409, "DOCUMENTS_CHANGED");
    assert.deepEqual([(await withUs("mine")).length, (await handovers("mine")).length, storage.files.size], [4, 0, 0]);
  });

  let handoverId = "";
  await t.test("everything is saved together", async () => {
    const saved = await ok(give("mine", { parentName: "  Sunita O'Brien ", parentRelation: "MOTHER" }));
    handoverId = saved.handoverId;
    assert.match(saved.receiptNo, /^HND-[2-9A-HJ-NP-Z]{8}$/);
    assert.deepEqual(Object.keys(saved).sort(), ["handoverId", "receiptNo", "studentId"]);
    const [row] = await handovers("mine");
    assert.deepEqual(
      [row.parentName, row.parentRelation, row.studentName, row.staffName, row.rackName, row.handedOverById, row.handedOverOn.toISOString().slice(0, 10)],
      ["Sunita O'Brien", "MOTHER", "Student mine", "admin", "Samara University", users.admin.id, istDay(new Date())],
    );
    assert.deepEqual([row.studentSignatureHash, row.parentSignatureHash], [sha256(STUDENT_SIGNATURE), sha256(PARENT_SIGNATURE)]);
    // Private, in the same folder as the other files of this student.
    assert.equal(storage.files.size, 2);
    for (const key of storage.files.keys()) assert.ok(key.startsWith(`crm/test/${orgA}/${students.mine}/`), key);
    assert.equal(row.papers.length, 4);
    assert.ok(row.papers.every((paper: any) => paper.removal === "RETURNED" && paper.removedById === users.admin.id && paper.removedAt && paper.removeReason.includes(saved.receiptNo)));
    assert.equal((await withUs("mine")).length, 0);
    const logs = await inOrg<any[]>(orgA, (tx) => tx.auditLog.findMany({ where: { recordId: students.mine, action: "hard_copy.handed_over" } }));
    assert.equal(logs.length, 1);
    assert.deepEqual([logs[0].actorUserId, logs[0].metadata.documents.length], [users.admin.id, 4]);
    assert.ok(!/Sunita|cloudinary|crm\/test/.test(JSON.stringify(logs[0].metadata)));
  });

  await t.test("the student leaves the list, and Hard Copy says when the papers were handed over", async () => {
    assert.deepEqual(await shown(), ids("direct", "cancelled"));
    assert.ok((await hardCopyIds("admin", "&status=NOT_RECEIVED")).includes(students.mine));
    const of = async (name: string) => (await hardCopies("admin", `&search=${encodeURIComponent(`Student ${name}`)}`)).data[0];
    assert.equal((await of("mine")).handedOverOn, istDay(new Date()));
    assert.equal((await of("direct")).handedOverOn, null);
    assert.ok((await detail("mine")).history.every(({ removal }: any) => removal === "RETURNED"));
    await refused(give("mine", { receiptIds: randomUUID() }), 409, "ALREADY_HANDED_OVER");
  });

  await t.test("the history finds it, without the location of the signatures", async () => {
    const [row] = await history();
    assert.deepEqual([row.handoverId, row.documents.length, row.parentRelation, row.staffName, row.handedOverOn], [handoverId, 4, "MOTHER", "admin", istDay(new Date())]);
    assert.ok(!/ignature|cloudinary/.test(JSON.stringify(row)));
    const today = istDay(new Date());
    for (const [query, count] of [[`&search=${row.receiptNo.toLowerCase()}`, 1], ["&search=Student%20mine", 1], ["&search=nobody", 0], [`&from=${today}&to=${today}`, 1], [`&to=2026-01-01`, 0]] as const)
      assert.equal((await history(query)).length, count, query);
  });

  await t.test("the receipt is a PDF, and a changed or missing signature never gives one", async () => {
    const file = await receipt(handoverId), body = Buffer.from(await file.arrayBuffer());
    assert.deepEqual([file.status, file.headers.get("content-type"), body.subarray(0, 5).toString()], [200, "application/pdf", "%PDF-"]);
    assert.match(file.headers.get("content-disposition")!, /^attachment; filename="handover-HND-\w{8}\.pdf"$/);
    assert.ok((body.toString("latin1").match(/\/Subtype \/Image/g) ?? []).length >= 2);
    const [key, original] = [...storage.files][0]!;
    storage.files.set(key, png({ from: 10, to: 90 }));
    await refused(receipt(handoverId).then(async (reply) => ({ status: reply.status, json: await reply.json() })), 409, "SIGNATURE_CHANGED");
    storage.files.delete(key);
    await refused(receipt(handoverId).then(async (reply) => ({ status: reply.status, json: await reply.json() })), 502, "SIGNATURE_UNAVAILABLE");
    storage.files.set(key, original);
    assert.equal((await receipt(randomUUID())).status, 404);
  });

  await t.test("the database keeps the handover and its papers as they are", async () => {
    const change = (run: (tx: any) => Promise<unknown>) => inOrg(orgA, run);
    await assert.rejects(change((tx) => tx.documentHandover.updateMany({ where: { id: handoverId }, data: { parentName: "Other" } })), /permission denied/i);
    const changed = await change((tx) => tx.hardCopyReceipt.updateMany({ where: { handoverId }, data: { removeReason: "Other" } }));
    assert.deepEqual(changed, { count: 0 });
    // A paper cannot be returned without a handover, and a mistake cannot have one.
    for (const data of [{ removal: "RETURNED" }, { removal: "MISTAKE", handoverId }])
      await assert.rejects(
        change((tx) => tx.hardCopyReceipt.updateMany({ where: { studentId: students.direct }, data: { removedAt: new Date(), removedById: users.admin.id, removeReason: "x", ...data } })),
        /HardCopyReceipt_handover_check|constraint/i,
      );
    const [grants] = await inOrg<any[]>(orgA, (tx) => tx.$queryRaw`SELECT
      has_table_privilege('crm_app', '"DocumentHandover"', 'UPDATE') OR has_any_column_privilege('crm_app', '"DocumentHandover"', 'UPDATE') AS "update",
      has_table_privilege('crm_app', '"DocumentHandover"', 'DELETE') AS "delete", has_table_privilege('crm_app', '"DocumentHandover"', 'INSERT') AS "insert"`);
    assert.deepEqual(grants, { update: false, delete: false, insert: true });
  });

  await t.test("the Hard Copy page can no longer return a paper", async () => {
    const path = `${HARD_COPY}/students/${students.direct}/remove`;
    await refused(call("admin", "POST", path, { document: "AADHAAR", removal: "RETURNED", reason: "Took it home" }), 400, "VALIDATION_ERROR");
    assert.equal((await withUs("direct")).length, 1);
  });

  await t.test("papers of a cancelled student go back too, and a second round is a new handover", async () => {
    await ok(give("cancelled"));
    assert.deepEqual(await hardCopyIds("admin", "&status=CANCELLED"), []);
    await handIn("mine", "PASSPORT");
    assert.equal((await hardCopies("admin", "&search=Student%20mine")).data[0].handedOverOn, null);
    await ok(give("mine"));
    assert.deepEqual((await handovers("mine")).map(({ papers: items }) => items.length).sort(), [1, 4]);
  });

  await t.test("two people at the same moment: one handover, and the files of the other are removed", async () => {
    await clearAll();
    storage.files.clear();
    await handIn("mine", ...HARD_COPY_DOCUMENTS);
    const forms = [await form("mine"), await form("mine")];
    const replies = await Promise.all(forms.map((body) => call("admin", "POST", `${ROOT}/students/${students.mine}`, body)));
    assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
    assert.deepEqual([(await handovers("mine")).length, storage.files.size], [1, 2]);
  });

  await t.test("the same form sent twice gives the same handover", async () => {
    await clearAll();
    storage.files.clear();
    await handIn("mine", "PASSPORT");
    const requestId = randomUUID(), receiptIds = (await papers("mine"))[0]!.receiptId;
    const replies = await Promise.all([give("mine", { requestId, receiptIds }), give("mine", { requestId, receiptIds })]);
    const later = await give("mine", { requestId, receiptIds });
    assert.deepEqual([...replies, later].map(({ status }) => status), [200, 200, 200]);
    assert.equal(new Set([...replies, later].map(({ json }) => json.data.handoverId)).size, 1);
    assert.deepEqual([(await handovers("mine")).length, storage.files.size], [1, 2]);
    await refused(give("direct", { requestId, receiptIds }), 400, "VALIDATION_ERROR");
  });

  await t.test("the signatures stay when the answer of the database is lost after saving", async () => {
    await clearAll();
    storage.files.clear();
    await handIn("mine", "PASSPORT");
    const body = await form("mine");
    const original = (prisma as any).$transaction;
    let lost = false;
    (prisma as any).$transaction = async (...args: unknown[]) => {
      const before = (await handovers("mine")).length, result = await original.apply(prisma, args);
      if (!lost && !before && (await handovers("mine")).length) {
        lost = true;
        throw new Error("Connection lost");
      }
      return result;
    };
    try {
      await ok(call("admin", "POST", `${ROOT}/students/${students.mine}`, body));
    } finally {
      (prisma as any).$transaction = original;
    }
    assert.deepEqual([lost, (await handovers("mine")).length, storage.files.size], [true, 1, 2]);
  });
});

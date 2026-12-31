import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import test from "node:test";
import express from "express";
import sharp from "sharp";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { useFakeCloudinary } from "./cloudinary-test-fake.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { prisma }, { errorHandler }, { studentStaffRouter }, { studentRouter }, { paymentsRouter }, { resolveStudentFile }, { parseStoredFileKey, toStoredFileKey }, { migrateLocalFiles }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../lib/prisma.js"),
  import("../../lib/errors.js"),
  import("./staff-routes.js"),
  import("./routes.js"),
  import("../payments/routes.js"),
  import("./upload.js"),
  import("./stored-file.js"),
  import("./local-file-migration.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("test image")]);

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

test("student files are stored privately in Cloudinary and older local files still work", async (t) => {
  const cloud = useFakeCloudinary(t);
  const orgA = randomUUID(), orgB = randomUUID();
  const users = {
    admin: { id: randomUUID(), organizationId: orgA, role: "CRM_ORGANIZATION_ADMIN" },
    counsellor: { id: randomUUID(), organizationId: orgA, role: "COUNSELLOR" },
    otherCounsellor: { id: randomUUID(), organizationId: orgA, role: "COUNSELLOR" },
    accounts: { id: randomUUID(), organizationId: orgA, role: "ACCOUNTS" },
    student: { id: randomUUID(), organizationId: orgA, role: "STUDENT" },
    otherStudent: { id: randomUUID(), organizationId: orgA, role: "STUDENT" },
    foreignAccounts: { id: randomUUID(), organizationId: orgB, role: "ACCOUNTS" },
    foreignAdmin: { id: randomUUID(), organizationId: orgB, role: "CRM_ORGANIZATION_ADMIN" },
  } as const;
  type Who = keyof typeof users;
  const tokens = new Map<Who, string>();
  const studentId = randomUUID(), otherStudentId = randomUUID(), leadId = randomUUID(), letterType = randomUUID(), applicationId = randomUUID();
  let countryId = "";

  const app = express();
  // The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL.
  app.use((req, _res, next) => {
    Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
    next();
  });
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/student", studentRouter);
  app.use("/api/organization/students", studentStaffRouter);
  app.use("/api/organization/payments", paymentsRouter);
  app.use(errorHandler);
  const server = app.listen(0);

  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(resolveStudentFile(`student/${orgA}`)!, { recursive: true, force: true });
    for (const organizationId of [orgA, orgB])
      await inOrg(organizationId, async (tx) => {
        const where = { organizationId };
        for (const model of ["notification", "auditLog", "paymentProof", "payment", "studentDocument", "collegeApplication", "student", "lead", "branch", "college", "lookupValue", "roleGrant", "refreshToken", "user"])
          await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
        await tx.organization.deleteMany({ where: { id: organizationId } });
      });
    // Another test running at the same time may have picked this state. Wait until it has cleaned up.
    for (let attempt = 1; countryId; attempt += 1) {
      try {
        await inOrg(orgA, async (tx) => {
          await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
          await tx.state.deleteMany({ where: { countryId } });
          await tx.country.delete({ where: { id: countryId } });
        });
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "P2003" || attempt === 40) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    await client.$disconnect();
    await prisma.$disconnect();
  });

  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `stored-files-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, user] of Object.entries(users)) {
        if (user.organizationId !== organizationId) continue;
        const familyId = randomUUID();
        await tx.user.create({ data: { id: user.id, organizationId, email: `${user.id}@test.invalid`, name, role: user.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: user.id, organizationId, role: user.role as never, sessionId: familyId }));
      }
      await tx.roleGrant.createMany({ data: [["COUNSELLOR", "students:read"], ["COUNSELLOR", "students:write"], ["ACCOUNTS", "payments:verify"]].map(([role, permission]) => ({ id: randomUUID(), organizationId, role, permission, scope: "ALL" })) });
    });
  await inOrg(orgA, async (tx) => {
    const country = await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } });
    countryId = country.id;
    const state = await tx.state.create({ data: { countryId, name: "Test", stateCode: "ZZ" } });
    const branchId = randomUUID(), collegeId = randomUUID();
    await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `F-${branchId.slice(0, 6)}`, branchNumber: 1 } });
    await tx.lead.create({ data: { id: leadId, organizationId: orgA, ownerId: users.counsellor.id, assignedToId: users.counsellor.id, name: "Lead", phone: "9000000001", branchId, stateId: state.id } });
    for (const [id, user, lead] of [[studentId, users.student, leadId], [otherStudentId, users.otherStudent, null]] as const)
      await tx.student.create({ data: { id, organizationId: orgA, userId: user.id, leadId: lead, branchId, stateId: state.id, fullName: "Student", phone: "9000000000", registrationNo: id, registrationId: id } });
    await tx.lookupValue.create({ data: { id: letterType, organizationId: orgA, category: "student_document_type", code: "ADMISSION_LETTER", label: "Admission Letter" } });
    await tx.college.create({ data: { id: collegeId, organizationId: orgA, name: "College", city: "A", country: "Test" } });
    await tx.collegeApplication.create({ data: { id: applicationId, organizationId: orgA, studentId, collegeId, preference: 1 } });
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const request = (who: Who, path: string, body?: FormData) => fetch(`http://127.0.0.1:${address.port}/api/${path}`, {
    method: body ? "POST" : "GET", body, headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}` },
  });
  const form = (file: Buffer, name: string, fields: Record<string, string> = {}) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    body.set("file", new Blob([new Uint8Array(file)]), name);
    return body;
  };
  const submitProof = (who: Who, utr: string, file = png) => request(who, "student/me/payments/proof", form(file, "proof.png", { amount: "100", utr, paidOn: "2026-12-01", stage: "REMAINING" }));
  const uploadLetter = (who: Who, file = pdf, name = "letter.pdf") => request(who, `organization/students/${studentId}/admission-letter`, form(file, name));
  const paymentsOf = (id: string) => inOrg(orgA, (tx) => tx.payment.findMany({ where: { studentId: id }, include: { proofs: true } })) as Promise<any[]>;
  const documents = () => inOrg(orgA, (tx) => tx.studentDocument.findMany({ where: { studentId }, orderBy: { version: "asc" } })) as Promise<any[]>;
  const saveLocal = (fileKey: string, file: Buffer) => mkdir(dirname(resolveStudentFile(fileKey)!), { recursive: true }).then(() => writeFile(resolveStudentFile(fileKey)!, file));

  await t.test("a payment proof opens only for its student and for Accounts of the same organization", async () => {
    assert.equal((await submitProof("student", "UTR-1")).status, 201);
    const [payment] = await paymentsOf(studentId);
    // Accounts opens registration receipts only.
    await inOrg(orgA, (tx) => tx.payment.update({ where: { id: payment.id }, data: { stage: "REGISTRATION" } }));
    assert.ok(parseStoredFileKey(payment.proofFileKey));
    assert.equal(payment.proofs[0].storageKey, payment.proofFileKey);
    assert.equal(cloud.files.size, 1);
    await assert.rejects(access(resolveStudentFile(`student/${orgA}`)!), "nothing is saved on this machine");
    for (const [who, path] of [["student", `student/me/payments/${payment.id}/proof`], ["accounts", `organization/payments/${payment.id}/proof`]] as const) {
      const response = await request(who, path);
      assert.equal(response.status, 200, who);
      assert.equal(response.headers.get("content-type"), "image/png");
      assert.equal(response.headers.get("content-disposition"), "inline");
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    }
    assert.equal((await request("otherStudent", `student/me/payments/${payment.id}/proof`)).status, 404);
    assert.equal((await request("student", `organization/payments/${payment.id}/proof`)).status, 403);
    assert.equal((await request("foreignAccounts", `organization/payments/${payment.id}/proof`)).status, 404);
  });

  await t.test("a failed upload or save leaves no payment and no stray file", async () => {
    const before = cloud.files.size;
    cloud.failUploads = true;
    assert.equal((await submitProof("otherStudent", "UTR-2")).status, 502);
    cloud.failUploads = false;
    // Someone else submits the same UTR while this file is uploading.
    cloud.duringUpload = () => inOrg(orgA, (tx) => tx.payment.updateMany({ where: { studentId }, data: { utr: "UTR-2" } }));
    assert.equal((await submitProof("otherStudent", "UTR-2")).status, 409);
    cloud.duringUpload = undefined;
    assert.deepEqual(await paymentsOf(otherStudentId), []);
    assert.equal(cloud.files.size, before);
  });

  await t.test("staff letters are checked, stored in Cloudinary and limited to the assigned counsellor", async () => {
    const before = cloud.files.size;
    assert.equal((await uploadLetter("counsellor", Buffer.from("plain text"), "letter.txt")).status, 415);
    assert.equal((await uploadLetter("counsellor", Buffer.concat([pdf, Buffer.alloc(5 * 1024 * 1024)]))).status, 413);
    assert.equal((await uploadLetter("otherCounsellor")).status, 404);
    assert.equal((await uploadLetter("foreignAdmin")).status, 404);
    assert.equal((await uploadLetter("accounts")).status, 403);
    assert.equal((await uploadLetter("student")).status, 403);
    // The student moves to another counsellor while the file is uploading.
    cloud.duringUpload = () => inOrg(orgA, (tx) => tx.lead.update({ where: { id: leadId }, data: { assignedToId: users.otherCounsellor.id } }));
    assert.equal((await uploadLetter("counsellor")).status, 404);
    cloud.duringUpload = undefined;
    await inOrg(orgA, (tx) => tx.lead.update({ where: { id: leadId }, data: { assignedToId: users.counsellor.id } }));
    assert.equal(cloud.files.size, before);
    assert.deepEqual(await documents(), []);

    const uploaded = await uploadLetter("counsellor");
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    assert.equal((await uploaded.text()).includes("cloudinary"), false);
    const [letter] = await documents();
    assert.equal(letter.storageProvider, "CLOUDINARY");
    assert.equal(letter.fileKey, toStoredFileKey(letter));
    const path = `organization/students/${studentId}/documents/${letter.id}/file`;
    assert.equal((await request("counsellor", path)).status, 200);
    assert.equal((await request("otherCounsellor", path)).status, 404);
    assert.equal((await request("foreignAdmin", path)).status, 404);
  });

  await t.test("the admin uploads a document for a student, who sees it in the portal", async () => {
    const [marksheet, foreignType] = [randomUUID(), randomUUID()];
    for (const [id, organizationId] of [[marksheet, orgA], [foreignType, orgB]] as const)
      await inOrg(organizationId, (tx) => tx.lookupValue.create({ data: { id, organizationId, category: "student_document_type", code: "MARKSHEET_10", label: "10th Marksheet" } }));
    const upload = (who: Who, docTypeId: string | null = marksheet, file = pdf, name = "10th.pdf", id = otherStudentId) =>
      request(who, `organization/students/${id}/documents`, form(file, name, docTypeId ? { docTypeId } : {}));
    const saved = () => inOrg(orgA, (tx) => tx.studentDocument.findMany({ where: { studentId: otherStudentId }, orderBy: { version: "asc" } })) as Promise<any[]>;
    const before = cloud.files.size;
    for (const who of ["counsellor", "accounts", "student", "otherStudent"] as const) assert.equal((await upload(who)).status, 403, who);
    assert.equal((await upload("foreignAdmin")).status, 404);
    assert.equal((await upload("admin", marksheet, pdf, "10th.pdf", randomUUID())).status, 404);
    for (const type of [null, letterType, foreignType, randomUUID()]) assert.equal((await upload("admin", type)).status, 400);
    assert.equal((await upload("admin", marksheet, Buffer.from("plain text"), "10th.pdf")).status, 415);
    assert.equal((await upload("admin", marksheet, Buffer.concat([pdf, Buffer.alloc(10 * 1024 * 1024)]))).status, 413);
    assert.equal(cloud.files.size, before);
    assert.deepEqual(await saved(), []);

    const uploaded = await upload("admin");
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    assert.equal((await uploaded.text()).includes("cloudinary"), false);
    assert.equal((await upload("admin", marksheet, png, "10th.png")).status, 201);
    const [first, second] = await saved();
    assert.deepEqual([first.version, second.version, second.uploadedById, second.kind], [1, 2, users.admin.id, "UPLOAD"]);
    assert.equal(await inOrg(orgA, (tx) => tx.auditLog.count({ where: { action: "student.document_uploaded_by_admin", recordId: otherStudentId, actorUserId: users.admin.id } })), 2);

    const portal = ((await (await request("otherStudent", "student/me")).json()) as any).data;
    assert.equal(portal.documents[0].id, second.id, "the portal shows the newest version");
    assert.equal(portal.documents[0].fileName, "10th.png");
    const opened = await request("otherStudent", `student/me/documents/${second.id}/file`);
    assert.equal(opened.status, 200);
    assert.deepEqual(Buffer.from(await opened.arrayBuffer()), png);
    assert.equal((await request("student", `student/me/documents/${second.id}/file`)).status, 404, "other students cannot open it");

    const photo = await sharp({ create: { width: 3600, height: 2700, channels: 3, background: "white", noise: { type: "gaussian", mean: 150, sigma: 25 } } }).jpeg({ quality: 95 }).toBuffer();
    assert.ok(photo.length > 1024 * 1024 && photo.length < 10 * 1024 * 1024);
    const large = await upload("admin", marksheet, photo, "10th.jpeg");
    assert.equal(large.status, 201, await large.clone().text());
    const stored = (await saved()).at(-1)!;
    assert.ok(stored.sizeBytes < photo.length / 2, "a large photo is stored compressed");
    assert.equal(cloud.files.get(stored.cloudinaryPublicId)!.length, stored.sizeBytes);
    // The registration is cancelled while the file is uploading.
    const count = cloud.files.size;
    cloud.duringUpload = () => inOrg(orgA, (tx) => tx.student.update({ where: { id: otherStudentId }, data: { cancelledAt: new Date(), cancelledById: users.admin.id, cancelReason: "Test" } }));
    assert.equal((await upload("admin")).status, 409);
    cloud.duringUpload = undefined;
    assert.equal(cloud.files.size, count, "the unsaved file is removed");
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: otherStudentId }, data: { cancelledAt: null, cancelledById: null, cancelReason: null } }));

    const docx = Buffer.from("PK\x03\x04[Content_Types].xml word/document.xml");
    assert.equal((await upload("admin", marksheet, docx, "10th.docx")).status, 201);
    const wordPath = `organization/students/${otherStudentId}/documents/${(await saved()).at(-1)!.id}/file`;
    assert.equal((await request("admin", wordPath)).status, 415, "Word files have no preview");
    const downloaded = await request("admin", `${wordPath}?download=1`);
    assert.equal(downloaded.status, 200);
    assert.match(downloaded.headers.get("content-disposition")!, /^attachment/);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), docx);
    for (const who of ["foreignAdmin", "otherCounsellor"] as const) assert.equal((await request(who, `${wordPath}?download=1`)).status, 404, who);
    assert.equal((await request("accounts", `${wordPath}?download=1`)).status, 403);

    const detail = async (who: Who, id: string) => ((await (await request(who, `organization/students/${id}`)).json()) as any).data;
    assert.deepEqual((await detail("admin", otherStudentId)).documentTypes.map(({ id }: any) => id), [marksheet]);
    assert.equal((await detail("counsellor", studentId)).documentTypes, undefined);

    await inOrg(orgA, (tx) => tx.student.update({ where: { id: otherStudentId }, data: { cancelledAt: new Date(), cancelledById: users.admin.id, cancelReason: "Test" } }));
    assert.equal((await upload("admin")).status, 409, "a cancelled registration takes no documents");
    await inOrg(orgA, (tx) => tx.student.update({ where: { id: otherStudentId }, data: { cancelledAt: null, cancelledById: null, cancelReason: null } }));
  });

  await t.test("the migration moves older local files, keeps the originals and can be repeated", async () => {
    const newKey = (organizationId: string = orgA) => `student/${organizationId}/${studentId}/documents/${randomUUID()}.pdf`;
    const letterKey = newKey(), visaKey = newKey(), missingKey = newKey(), foreignKey = newKey(orgB), documentId = randomUUID();
    await Promise.all([saveLocal(letterKey, pdf), saveLocal(visaKey, png)]);
    await saveLocal(`student/${orgA}/${studentId}/documents/unused.pdf`, pdf);
    await inOrg(orgA, async (tx) => {
      await tx.studentDocument.create({ data: { id: documentId, organizationId: orgA, studentId, docTypeId: letterType, kind: "UPLOAD", version: 9, fileKey: letterKey, fileName: "letter.pdf", mimeType: "application/pdf" } });
      await tx.collegeApplication.update({ where: { id: applicationId }, data: { letterFileKey: letterKey, visaFileKey: visaKey, invitationFileKey: missingKey } });
      await tx.student.update({ where: { id: studentId }, data: { ticketFileKey: foreignKey } });
    });
    const records = () => inOrg(orgA, async (tx) => ({
      application: await tx.collegeApplication.findFirst({ where: { id: applicationId }, select: { letterFileKey: true, visaFileKey: true, invitationFileKey: true } }),
      document: await tx.studentDocument.findFirst({ where: { id: documentId } }),
      student: await tx.student.findFirst({ where: { id: studentId }, select: { ticketFileKey: true } }),
      moves: await tx.auditLog.count({ where: { organizationId: orgA, action: "storage.file_moved_to_cloudinary" } }),
    })) as Promise<any>;
    const read = async (kind: string) => {
      const response = await request("student", `student/me/admissions/${applicationId}/${kind}/file`);
      assert.equal(response.status, 200, kind);
      return Buffer.from(await response.arrayBuffer());
    };
    assert.deepEqual(await read("letter"), pdf);

    const before = await records(), cloudFiles = cloud.files.size;
    const plan = await migrateLocalFiles(orgA);
    assert.deepEqual({ mode: plan.mode, ready: plan.ready, moved: plan.moved, unused: plan.filesOnDiskWithoutLocalRecord }, { mode: "dry-run", ready: 2, moved: 0, unused: 1 });
    assert.deepEqual(plan.problems.map(({ problem }) => problem).sort(), ["MISSING_OR_UNSUPPORTED", "NOT_A_LOCAL_PATH"]);
    assert.deepEqual(await records(), before);
    assert.equal(cloud.files.size, cloudFiles);

    cloud.failUploads = true;
    assert.equal((await migrateLocalFiles(orgA, true)).moved, 0);
    assert.deepEqual(await records(), before);
    cloud.failUploads = false;

    assert.equal((await migrateLocalFiles(orgB, true)).ready, 0, "another organization's files are not touched");
    assert.equal((await migrateLocalFiles(orgA, true)).moved, 2);
    const moved = await records();
    assert.equal(moved.document.storageProvider, "CLOUDINARY");
    assert.equal(moved.document.fileKey, moved.application.letterFileKey, "the application still finds its letter");
    assert.ok(parseStoredFileKey(moved.application.visaFileKey));
    assert.equal(moved.application.invitationFileKey, missingKey);
    assert.equal(moved.student.ticketFileKey, foreignKey);
    assert.equal(moved.moves, 2);
    assert.deepEqual(await read("letter"), pdf);
    assert.deepEqual(await read("visa"), png);
    for (const fileKey of [letterKey, visaKey]) await access(resolveStudentFile(fileKey)!);

    const again = await migrateLocalFiles(orgA, true);
    assert.deepEqual({ ready: again.ready, moved: again.moved }, { ready: 0, moved: 0 });
    assert.deepEqual(await records(), moved);
  });
});

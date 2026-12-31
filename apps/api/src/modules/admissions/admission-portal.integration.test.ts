import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import test from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { admissionRoleApiBoundary }, { admissionRouter }, { studentRouter }, { errorHandler }, { resolveStudentFile }, { seedAdmissionLookups }, { prisma }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../student/routes.js"),
  import("../../lib/errors.js"),
  import("../student/upload.js"),
  import("./lookup-seed.js"),
  import("../../lib/prisma.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

test("Admission portal: open steps for Admission only, letter isolation, and read-only documents", async (t) => {
  const organizationId = randomUUID();
  const inOrg = <T>(run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
    return run(tx);
  }, { timeout: 20_000 });
  const users = {
    admin: { id: randomUUID(), role: "CRM_ORGANIZATION_ADMIN" },
    owner: { id: randomUUID(), role: "ADMISSION" },
    other: { id: randomUUID(), role: "ADMISSION" },
    counsellor: { id: randomUUID(), role: "COUNSELLOR" },
    studentTwo: { id: randomUUID(), role: "STUDENT" },
    studentOne: { id: randomUUID(), role: "STUDENT" },
  } as const;
  type Who = keyof typeof users;
  const tokens = new Map<Who, string>();
  const collegeA = randomUUID(), collegeB = randomUUID();
  const two = randomUUID(), one = randomUUID();
  const appA = randomUUID(), appB = randomUUID(), appOne = randomUUID();
  const marksheet = randomUUID(), letterType = randomUUID(), hivReport = randomUUID();
  const letterForB = randomUUID(), counsellorTwo = randomUUID(), counsellorOne = randomUUID();

  useFakeCloudinary(t);

  // The database allows a single INTERNAL workspace, so this SAAS test workspace is presented as INTERNAL.
  const originalTransaction = (prisma as any).$transaction;
  (prisma as any).$transaction = (run: any, options: any) => typeof run !== "function"
    ? originalTransaction.call(prisma, run, options)
    : originalTransaction.call(prisma, (tx: any) => run(new Proxy(tx, {
        get: (target, key) => key !== "organization" ? target[key] : {
          findFirst: async (args: any) => {
            const row = await target.organization.findFirst(args);
            return row && "workspaceType" in row ? { ...row, workspaceType: "INTERNAL" } : row;
          },
        },
      })), options);
  let countryId: string | undefined;

  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
    next();
  });
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api", admissionRoleApiBoundary);
  app.use("/api/organization/admissions", admissionRouter);
  app.use("/api/student", studentRouter);
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    await inOrg(async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `portal-${organizationId}`, workspaceType: "SAAS" } });
      for (const [name, user] of Object.entries(users)) {
        const familyId = randomUUID();
        await tx.user.create({ data: { id: user.id, organizationId, email: `${user.id}@test.invalid`, name, role: user.role, status: "ACTIVE", mustChangePassword: false } });
        await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
        tokens.set(name as Who, accessToken({ userId: user.id, organizationId, role: user.role as never, sessionId: familyId }));
      }
      const grants: Array<[string, string]> = [
        ["ADMISSION", "applications:read"], ["ADMISSION", "applications:manage"], ["ADMISSION", "colleges:read"],
        ["CRM_ORGANIZATION_ADMIN", "applications:read"], ["CRM_ORGANIZATION_ADMIN", "applications:manage"],
        ["COUNSELLOR", "students:write"],
      ];
      await tx.roleGrant.createMany({ data: grants.map(([role, permission]) => ({ id: randomUUID(), organizationId, role, permission, scope: "ALL" })) });
      await seedAdmissionLookups(tx, organizationId);
      await tx.lookupValue.createMany({ data: [
        { id: marksheet, organizationId, category: "student_document_type", code: "MARKSHEET", label: "Marksheet" },
        { id: hivReport, organizationId, category: "student_document_type", code: "HIV_REPORT", label: "HIV Report" },
        { id: letterType, organizationId, category: "student_document_type", code: "ADMISSION_LETTER", label: "Admission Letter" },
      ] });
      await tx.college.createMany({ data: [
        { id: collegeA, organizationId, name: "Portal College A", city: "A", country: "Test" },
        { id: collegeB, organizationId, name: "Portal College B", city: "B", country: "Test" },
      ] });
      await tx.employeeCollegeAccess.createMany({ data: [users.owner, users.other, users.counsellor].flatMap(({ id }) =>
        [collegeA, collegeB].map((collegeId) => ({ organizationId, employeeId: id, collegeId }))) });
      let state = await tx.state.findFirst({ select: { id: true } });
      if (!state) {
        const country = await tx.country.create({ data: { name: `Test ${organizationId}`, isoCode: organizationId.slice(0, 8) } });
        countryId = country.id;
        state = await tx.state.create({ data: { countryId: country.id, name: "Test", stateCode: "ZZ" } });
      }
      const branchId = randomUUID();
      await tx.branch.create({ data: { id: branchId, organizationId, stateId: state.id, branchName: "Test", branchCode: `T-${branchId.slice(0, 6)}`, branchNumber: 1 } });
      for (const [id, user, name] of [[two, users.studentTwo, "Two Colleges"], [one, users.studentOne, "One College"]] as const) {
        await tx.student.create({ data: { id, organizationId, userId: user.id, branchId, stateId: state.id, fullName: name, phone: "9000000000", registrationNo: id, registrationId: id, registrationCompletedAt: new Date() } });
        await tx.payment.create({ data: { organizationId, studentId: id, stage: "REGISTRATION", amount: 1, proofFileKey: "none", attemptNo: 1, status: "VERIFIED" } });
      }
      const createdAt = new Date(Date.now() - 86_400_000);
      await tx.collegeApplication.createMany({ data: [
        { id: appA, organizationId, studentId: two, collegeId: collegeA, preference: 1, assignedToId: users.owner.id, createdAt },
        { id: appB, organizationId, studentId: two, collegeId: collegeB, preference: 2, assignedToId: users.owner.id, createdAt, letterFileKey: "letter-b", letterReceivedAt: new Date() },
        { id: appOne, organizationId, studentId: one, collegeId: collegeA, preference: 1, assignedToId: users.owner.id, createdAt },
      ] });
      const letter = (id: string, studentId: string, version: number, fileKey: string, uploadedById: string) =>
        ({ id, organizationId, studentId, docTypeId: letterType, kind: "UPLOAD", version, fileKey, fileName: `${fileKey}.pdf`, mimeType: "application/pdf", uploadedById });
      await tx.studentDocument.createMany({ data: [
        letter(letterForB, two, 1, "letter-b", users.owner.id),
        letter(counsellorTwo, two, 2, "counsellor-two", users.counsellor.id),
        letter(counsellorOne, one, 1, "counsellor-one", users.counsellor.id),
      ] });
    });

    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const call = async (who: Who, method: string, path: string, body?: unknown) => {
      const file = body instanceof FormData;
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
        method,
        headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, ...(body && !file ? { "content-type": "application/json" } : {}) },
        body: file ? body : body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, json: await response.json().catch(() => null) as any };
    };
    const form = (fields: Record<string, string> = {}) => {
      const data = new FormData();
      for (const [key, value] of Object.entries(fields)) data.set(key, value);
      data.set("file", new Blob([pdf], { type: "application/pdf" }), "file.pdf");
      return data;
    };
    const base = "/api/organization/admissions";
    const steps: Array<[string, string, string, () => unknown]> = [
      ["exam", "PATCH", "exam", () => ({ examStatus: "SCHEDULED" })],
      ["invitation status", "PATCH", "invitation", () => ({ status: "APPLIED" })],
      ["visa status", "PATCH", "visa", () => ({ status: "APPLIED" })],
      ["invitation file", "POST", "invitation/file", () => form()],
      ["visa file", "POST", "visa/file", () => form()],
      ["letter", "POST", "letter", () => form()],
    ];

    await t.test("Counsellor letters show only under a certain college; other letters stay hidden", async () => {
      const single = (await call("owner", "GET", `${base}/applications/${appOne}`)).json.data;
      assert.deepEqual(single.staffLetters.map(({ id }: { id: string }) => id), [counsellorOne]);
      assert.equal(single.hasUnplacedLetter, false);
      const detail = (await call("owner", "GET", `${base}/applications/${appA}`)).json.data;
      assert.deepEqual(detail.staffLetters, []);
      assert.equal(detail.hasUnplacedLetter, true);
      assert.equal(JSON.stringify(detail).includes("letter-b"), false);
      assert.deepEqual(detail.student.documents, []);
      for (const id of [letterForB, counsellorTwo])
        assert.equal((await call("owner", "GET", `${base}/applications/${appA}/documents/${id}/file`)).status, 404);
      const admin = (await call("admin", "GET", `${base}/applications/${appA}`)).json.data;
      assert.equal(admin.student.documents.length, 2);
      assert.equal("staffLetters" in admin, false);
    });

    await t.test("Admin and Counsellor keep the step order; an unassigned Admission user is denied", async () => {
      for (const [name, method, path, body] of steps) {
        const admin = await call("admin", method, `${base}/applications/${appA}/${path}`, body());
        assert.equal(admin.status, 409, `admin ${name}`);
        const other = await call("other", method, `${base}/applications/${appA}/${path}`, body());
        assert.ok([403, 404].includes(other.status), `other ${name}: ${other.status}`);
      }
      const counsellor = await call("counsellor", "PATCH", `${base}/applications/${appA}/visa`, { status: "APPLIED" });
      assert.equal(counsellor.status, 409);
    });

    await t.test("The assigned Admission user can complete every step in any order", async () => {
      const early = await call("owner", "PATCH", `${base}/applications/${appA}/status`, { status: "APPLIED" });
      assert.equal(early.status, 409, "the Applied rule stays");
      for (const [name, method, path, body] of steps) {
        const result = await call("owner", method, `${base}/applications/${appA}/${path}`, body());
        assert.ok([200, 201].includes(result.status), `${name}: ${result.status} ${JSON.stringify(result.json)}`);
      }
      const detail = (await call("owner", "GET", `${base}/applications/${appA}`)).json.data;
      assert.equal(detail.status.code, "ADMISSION_LETTER_RECEIVED");
      assert.ok(detail.letterUrl && detail.invitationFileUrl && detail.visaFileUrl);
    });

    await t.test("Portal list applies college and status to the same application", async () => {
      const list = async (query: string) => (await call("owner", "GET", `${base}/portal/applications?${query}`)).json;
      const both = await list(`collegeId=${collegeA}&status=ADMISSION_LETTER_RECEIVED`);
      assert.deepEqual(both.data.map((row: any) => row.applications.map(({ id }: { id: string }) => id)), [[appA]]);
      assert.equal((await list(`collegeId=${collegeB}&status=ADMISSION_LETTER_RECEIVED`)).meta.total, 0);
      const all = await list("");
      assert.deepEqual(all.data.find((row: any) => row.student.id === two).applications.map(({ id }: { id: string }) => id), [appA, appB]);
    });

    await t.test("Documents are only shown here: the review moved, and HIV Reports need their own permission", async () => {
      const upload = (docTypeId: string) => call("studentTwo", "POST", "/api/student/me/documents", form({ kind: "UPLOAD", docTypeId }));
      const first = await upload(marksheet), report = await upload(hivReport);
      assert.deepEqual([first.status, report.status], [201, 201], JSON.stringify([first.json, report.json]));
      // A document that is being checked cannot be replaced.
      assert.equal((await upload(marksheet)).status, 409);
      for (const who of ["owner", "admin"] as const)
        assert.equal((await call(who, "PATCH", `${base}/applications/${appA}/documents/${first.json.data.id}/review`, { status: "APPROVED" })).status, 410, who);
      assert.equal((await call("owner", "GET", `${base}/portal/overview`)).json.data.pendingDocs, 1);

      const pages = [`${base}/applications/${appA}`, `${base}/portal/students/${two}`, `${base}/portal/applications`];
      const seen = async (who: Who) => Promise.all(pages.map(async (path) => JSON.stringify((await call(who, "GET", path)).json)));
      const hidden = await seen("owner");
      assert.ok(hidden[0]!.includes(first.json.data.id) && hidden[1]!.includes(first.json.data.id));
      for (const page of hidden) assert.ok(!page.includes(report.json.data.id) && !page.includes("HIV") && !page.includes(hivReport));
      const file = `${base}/applications/${appA}/documents/${report.json.data.id}/file`;
      assert.equal((await call("owner", "GET", file)).status, 404);
      const alerts = async (userId: string) => inOrg((tx) => tx.notification.count({ where: { organizationId, userId, type: "admission.student_document_uploaded" } }));
      assert.equal(await alerts(users.owner.id), 1);

      await inOrg((tx) => tx.userPermission.create({ data: { id: randomUUID(), organizationId, userId: users.owner.id, permissionId: "documents:view-hiv", effect: "ALLOW", grantedBy: users.admin.id } }));
      const shown = await seen("owner");
      assert.ok(shown[0]!.includes(report.json.data.id) && shown[1]!.includes(report.json.data.id) && shown[2]!.includes(hivReport));
      assert.notEqual((await call("owner", "GET", file)).status, 404);
      assert.ok((await seen("admin"))[0]!.includes(report.json.data.id));
    });

    await t.test("Admin saves the exam while the application is Applied, and the letter does not wait for it", async () => {
      const setStatus = async (id: string, status: string) => assert.equal((await call("admin", "PATCH", `${base}/applications/${id}/status`, { status })).status, 200, status);
      const exam = (who: Who, id: string, body: unknown) => call(who, "PATCH", `${base}/applications/${id}/exam`, body);
      const { examTypes, examModes } = (await call("admin", "GET", `${base}/applications/${appOne}`)).json.data;
      assert.deepEqual([examTypes, examModes].map((options) => options.map(({ code }: { code: string }) => code)), [["EXAM", "INTERVIEW"], ["ONLINE", "OFFLINE"]]);
      const interview = { examStatus: "SCHEDULED", examTypeId: examTypes[1].id, examModeId: examModes[0].id, examAt: "2027-01-05T05:30:00.000Z" };

      await setStatus(appOne, "UNDER_COLLEGE_REVIEW");
      assert.equal((await exam("admin", appOne, interview)).status, 409);
      await setStatus(appOne, "APPLIED");
      const listed = (await call("admin", "GET", `${base}/applications?status=APPLIED`)).json;
      assert.deepEqual([listed.data.map(({ id }: { id: string }) => id), listed.meta.total], [[appOne], 1]);
      assert.ok([403, 404].includes((await exam("other", appOne, interview)).status));
      assert.equal((await exam("admin", appOne, { ...interview, examTypeId: examModes[0].id })).status, 400, "a mode is not a type");
      assert.equal((await exam("admin", appOne, interview)).status, 200);
      const saved = (await call("admin", "GET", `${base}/applications/${appOne}`)).json.data;
      assert.deepEqual([saved.examType.code, saved.examMode.code, saved.examStatus.code], ["INTERVIEW", "ONLINE", "SCHEDULED"]);
      assert.equal((await call("admin", "PATCH", `${base}/applications/${appOne}/invitation`, { status: "APPLIED" })).status, 409, "the invitation still waits for the letter");

      await setStatus(appB, "APPLIED");
      const letter = await call("admin", "POST", `${base}/applications/${appB}/letter`, form());
      assert.ok([200, 201].includes(letter.status), JSON.stringify(letter.json));
      assert.equal((await exam("admin", appB, interview)).status, 200, "still allowed after the letter");
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    const files = resolveStudentFile(`student/${organizationId}`);
    if (files) await rm(files, { recursive: true, force: true });
    (prisma as any).$transaction = originalTransaction;
    await inOrg(async (tx) => {
      const where = { organizationId };
      for (const model of ["notification", "auditLog", "collegeApplicationHistory", "collegeApplicationAssignmentHistory", "studentDocumentEvent", "studentDocument", "payment", "collegeApplication", "employeeCollegeAccess", "student", "branch", "college", "lookupValue", "userPermission", "roleGrant", "refreshToken", "user"])
        await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
      await tx.organization.delete({ where: { id: organizationId } });
      if (countryId) {
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.delete({ where: { id: countryId } });
      }
    });
    await client.$disconnect();
  }
});

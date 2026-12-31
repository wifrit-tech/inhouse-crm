import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import test, { after } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl?.includes("/crm_permissions_test"), "API test DATABASE_URL must target crm_permissions_test");
const [{ accessToken }, { paymentsRouter }, { errorHandler }, { resolveStudentFile }, { studentRouter }, { registerStudent }, { createAgentStudent }, { createAgentStudentImport }] = await Promise.all([
  import("../../lib/tokens.js"),
  import("./routes.js"),
  import("../../lib/errors.js"),
  import("../student/upload.js"),
  import("../student/routes.js"),
  import("../leads/import-service.js"),
  import("../agents/student-service.js"),
  import("../agents/import-service.js"),
]);
const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
after(() => client.$disconnect());

const inOrg = <T>(organizationId: string, run: (tx: any) => Promise<T>) => client.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return run(tx);
}, { timeout: 20_000 });

// Another test running at the same time may have picked this state. Wait until it has cleaned up.
const removeCountry = async (organizationId: string, countryId: string) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await inOrg(organizationId, async (tx) => {
        await tx.$executeRaw`LOCK TABLE "State" IN ACCESS EXCLUSIVE MODE`;
        await tx.state.deleteMany({ where: { countryId } });
        await tx.country.delete({ where: { id: countryId } });
      });
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
};

test("payment reads accept payments:read or payments:verify inside the caller's organization only", async () => {
  const orgA = randomUUID();
  const orgB = randomUUID();
  const users = {
    verifier: { id: randomUUID(), organizationId: orgA, role: "ACCOUNTS" },
    reader: { id: randomUUID(), organizationId: orgA, role: "COUNSELLOR" },
    neither: { id: randomUUID(), organizationId: orgA, role: "BATCH" },
    student: { id: randomUUID(), organizationId: orgA, role: "STUDENT" },
    foreignVerifier: { id: randomUUID(), organizationId: orgB, role: "ACCOUNTS" },
  } as const;
  type Who = keyof typeof users;
  const tokens = new Map<Who, string>();
  const studentId = randomUUID();
  const paymentId = randomUUID();
  const olderPayments = 60;
  const proofFileKey = `student/${orgA}/${studentId}/payments/proof.pdf`;
  const uploadedAt = new Date("2026-12-20T10:00:00.000Z");
  let countryId: string | undefined;

  const app = express();
  // The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL.
  app.use((req, _res, next) => {
    Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
    next();
  });
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/organization/payments", paymentsRouter);
  app.use(errorHandler);
  const server = app.listen(0);
  try {
    for (const organizationId of [orgA, orgB]) {
      await inOrg(organizationId, async (tx) => {
        await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `payments-${organizationId}`, workspaceType: "SAAS" } });
        for (const [name, user] of Object.entries(users)) {
          if (user.organizationId !== organizationId) continue;
          const familyId = randomUUID();
          await tx.user.create({ data: { id: user.id, organizationId, email: `${user.id}@test.invalid`, name, role: user.role, status: "ACTIVE", mustChangePassword: false } });
          await tx.refreshToken.create({ data: { id: randomUUID(), userId: user.id, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
          tokens.set(name as Who, accessToken({ userId: user.id, organizationId, role: user.role as never, sessionId: familyId }));
        }
        // Mirrors the default Accounts role: may verify, no payments:read.
        await tx.roleGrant.createMany({ data: [
          { id: randomUUID(), organizationId, role: "ACCOUNTS", permission: "payments:read", scope: "NONE" },
          { id: randomUUID(), organizationId, role: "ACCOUNTS", permission: "payments:verify", scope: "ALL" },
          { id: randomUUID(), organizationId, role: "COUNSELLOR", permission: "payments:read", scope: "ALL" },
          // Broad grants must not open staff payments to a student session.
          { id: randomUUID(), organizationId, role: "STUDENT", permission: "payments:verify", scope: "ALL" },
        ] });
      });
    }
    await inOrg(orgA, async (tx) => {
      // States are shared by every organization. Reusing another test's row would block its cleanup.
      const country = await tx.country.create({ data: { name: `Test ${orgA}`, isoCode: orgA.slice(0, 8) } });
      const state = await tx.state.create({ data: { countryId: country.id, name: "Test", stateCode: "ZZ" } });
      countryId = country.id;
      const branchId = randomUUID();
      await tx.branch.create({ data: { id: branchId, organizationId: orgA, stateId: state.id, branchName: "Test", branchCode: `T-${branchId.slice(0, 6)}`, branchNumber: 1 } });
      await tx.student.create({ data: { id: studentId, organizationId: orgA, userId: users.student.id, branchId, stateId: state.id, fullName: "Payment Student", phone: "9000000000", registrationNo: studentId, registrationId: studentId } });
      await tx.payment.createMany({ data: Array.from({ length: olderPayments }, (_, index) => ({
        id: randomUUID(), organizationId: orgA, studentId, stage: "REGISTRATION", amount: 1, proofFileKey: "none", attemptNo: index + 1, status: "REJECTED",
      })) });
      await tx.payment.create({ data: { id: paymentId, organizationId: orgA, studentId, stage: "REGISTRATION", amount: 100, paidOn: new Date("2026-12-01"), proofFileKey, attemptNo: olderPayments + 1, status: "PENDING" } });
      await tx.paymentProof.create({ data: { organizationId: orgA, paymentId, storageKey: proofFileKey, fileName: "proof.pdf", mimeType: "application/pdf", sizeBytes: pdf.length, uploadedById: users.student.id, uploadedAt } });
    });
    const proofPath = resolveStudentFile(proofFileKey);
    assert.ok(proofPath);
    await mkdir(dirname(proofPath), { recursive: true });
    await writeFile(proofPath, pdf);

    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = (who: Who, path = "", init: RequestInit = {}) => fetch(`http://127.0.0.1:${address.port}/api/organization/payments${path}`, {
      ...init,
      headers: { Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`, "Content-Type": "application/json" },
    });
    const list = async (who: Who, path = "") => {
      const response = await request(who, path);
      assert.equal(response.status, 200, await response.clone().text());
      return (await response.json() as { data: { payments: Array<Record<string, unknown>>; canDecide: boolean } }).data;
    };

    for (const who of ["verifier", "reader"] as const) {
      const data = await list(who);
      assert.equal(data.payments.length, olderPayments + 1, `${who} receives every payment, not one page`);
      assert.equal(data.canDecide, who === "verifier");
      const payment = data.payments.find(({ id }) => id === paymentId);
      assert.equal(payment?.submittedAt, uploadedAt.toISOString());
      assert.equal("proofFileKey" in payment!, false);
      assert.equal("proofs" in payment!, false);
      const counts = await request(who, "/counts");
      assert.equal(counts.status, 200);
      const { data: totals } = await counts.json() as { data: Record<string, number> };
      assert.equal(totals.PENDING, 1);
      assert.equal(totals.REJECTED, olderPayments);
      const proof = await request(who, `/${paymentId}/proof`);
      assert.equal(proof.status, 200);
      assert.equal(proof.headers.get("content-type"), "application/pdf");
    }

    for (const who of ["neither", "student"] as const)
      for (const path of ["", "/counts", `/${paymentId}/proof`])
        assert.equal((await request(who, path)).status, 403, `${who} ${path}`);

    // A reviewer in another organization sees only their own, empty, payment data.
    assert.deepEqual((await list("foreignVerifier")).payments, []);
    assert.deepEqual((await list("foreignVerifier", `?organizationId=${orgA}`)).payments, []);
    assert.equal((await request("foreignVerifier", `/${paymentId}/proof`)).status, 404);

    // Reading payments still does not allow deciding them.
    const decision = { method: "PATCH", body: JSON.stringify({ decision: "REJECTED", reason: "Not allowed" }) };
    for (const who of ["reader", "neither", "student"] as const)
      assert.equal((await request(who, `/${paymentId}/verify`, decision)).status, 403, who);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    const files = resolveStudentFile(`student/${orgA}`);
    if (files) await rm(files, { recursive: true, force: true });
    for (const organizationId of [orgA, orgB]) {
      await inOrg(organizationId, async (tx) => {
        const where = { organizationId };
        for (const model of ["paymentProof", "payment", "student", "branch", "roleGrant", "refreshToken", "user"])
          await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
        await tx.organization.deleteMany({ where: { id: organizationId } });
      });
    }
    if (countryId) await removeCountry(orgA, countryId);
  }
});

test("a payment is created only when a student submits proof of at least ₹0.01", async (t) => {
  useFakeCloudinary(t);
  const organizationId = randomUUID();
  const counsellor = randomUUID(), admission = randomUUID(), accounts = randomUUID(), oldUser = randomUUID();
  const leadId = randomUUID(), agentId = randomUUID(), branchId = randomUUID();
  const oldStudent = randomUUID(), placeholderId = randomUUID();
  const tokens = new Map<string, string>();
  let countryId: string | undefined;

  const app = express();
  app.use((req, _res, next) => {
    Object.defineProperty(req, "workspaceType", { get: () => "INTERNAL", set: () => undefined });
    next();
  });
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/student", studentRouter);
  app.use("/api/organization/payments", paymentsRouter);
  app.use(errorHandler);
  const server = app.listen(0);
  const signIn = (tx: any, userId: string, role: string) => {
    const familyId = randomUUID();
    tokens.set(userId, accessToken({ userId, organizationId, role: role as never, sessionId: familyId }));
    return tx.refreshToken.create({ data: { id: randomUUID(), userId, familyId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
  };
  const payments = (studentId?: string) => inOrg(organizationId, (tx) => tx.payment.findMany({
    where: { organizationId, ...(studentId ? { studentId } : {}) },
    select: { id: true, studentId: true, amount: true, status: true, attemptNo: true, proofFileKey: true, _count: { select: { proofs: true } } },
  })) as Promise<Array<{ id: string; studentId: string; amount: unknown; status: string; attemptNo: number; proofFileKey: string; _count: { proofs: number } }>>;
  try {
    const stateId = await inOrg(organizationId, async (tx) => {
      await tx.organization.create({ data: { id: organizationId, name: organizationId, slug: `submission-${organizationId}`, workspaceType: "SAAS" } });
      for (const [id, role] of [[counsellor, "COUNSELLOR"], [admission, "ADMISSION"], [accounts, "ACCOUNTS"], [oldUser, "STUDENT"]] as const) {
        await tx.user.create({ data: { id, organizationId, email: `${id}@test.invalid`, name: role, role, status: "ACTIVE", mustChangePassword: false } });
        await signIn(tx, id, role);
      }
      await tx.roleGrant.create({ data: { id: randomUUID(), organizationId, role: "ACCOUNTS", permission: "payments:verify", scope: "ALL" } });
      const country = await tx.country.create({ data: { name: `Test ${organizationId}`, isoCode: organizationId.slice(0, 8) } });
      const state = await tx.state.create({ data: { countryId: country.id, name: `Test ${organizationId}`, stateCode: "ZY" } });
      await tx.branch.create({ data: { id: branchId, organizationId, stateId: state.id, branchName: "Test", branchCode: `S-${branchId.slice(0, 6)}`, branchNumber: 1 } });
      await tx.agent.create({ data: { id: agentId, organizationId, name: "Test Agent", company: "Test", handledBy: "Test" } });
      await tx.lead.create({ data: { id: leadId, organizationId, ownerId: counsellor, assignedToId: counsellor, name: "Lead Student", phone: "9000000001", email: `${leadId}@test.invalid`, branchId, stateId: state.id } });
      // A student registered before this rule, with the empty row that registration used to create.
      await tx.student.create({ data: { id: oldStudent, organizationId, userId: oldUser, branchId, stateId: state.id, fullName: "Old Student", phone: "9000000004", registrationNo: oldStudent, registrationId: oldStudent } });
      await tx.payment.create({ data: { id: placeholderId, organizationId, studentId: oldStudent, stage: "REGISTRATION", amount: 0, proofFileKey: "", attemptNo: 1, status: "PENDING" } });
      countryId = country.id;
      return state.id as string;
    });

    // Registration from a lead, the agent form and the agent CSV creates students but no payment.
    const fromLead = await registerStudent({ organizationId, userId: counsellor, workspaceType: "INTERNAL", scope: "ALL" }, leadId, organizationId);
    assert.equal(fromLead.success, true);
    const fromForm = await createAgentStudent({ organizationId, actorUserId: admission, data: { firstName: "Form", phone: "9000000002", email: `${agentId}@test.invalid`, dob: new Date("2005-01-01"), branchId, stateId, agentId } });
    assert.deepEqual(Object.keys(fromForm).sort(), ["registrationId", "studentId"]);
    const csv = await createAgentStudentImport({
      organizationId, actorUserId: admission, actorRole: "ADMISSION", permissionScope: "ALL", sourceFileName: "test.csv", defaultAgentId: agentId, defaultAssigneeId: admission,
      rows: [{ rowNumber: 2, values: { firstname: "Csv", phone: "9000000003", dob: "2005-01-01", branch: branchId, state: stateId } }],
    });
    assert.equal(csv.summary.imported, 1);
    assert.equal(await inOrg(organizationId, (tx) => tx.student.count({ where: { organizationId } })), 4);
    assert.deepEqual((await payments()).map(({ id }) => id), [placeholderId]);

    const formUser = await inOrg(organizationId, async (tx) => {
      const { userId } = await tx.student.findFirst({ where: { id: fromForm.studentId }, select: { userId: true } });
      await signIn(tx, userId, "STUDENT");
      await signIn(tx, fromLead.studentUserId!, "STUDENT");
      return userId as string;
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const request = (userId: string, path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${address.port}/api/${path}`, {
      ...init, headers: { ...init.headers, Cookie: `crm_access=${encodeURIComponent(tokens.get(userId)!)}` },
    });
    const submit = (userId: string, amount: string | undefined, file: Buffer | null = pdf, reference: { utr?: string; paidOn?: string } = { utr: `UTR-${userId}`, paidOn: "2026-12-01" }, stage = "REMAINING") => {
      const body = new FormData();
      if (amount !== undefined) body.set("amount", amount);
      body.set("stage", stage);
      for (const [name, value] of Object.entries(reference)) body.set(name, value);
      if (file) body.set("file", new Blob([new Uint8Array(file)], { type: "application/pdf" }), "proof.pdf");
      return request(userId, "student/me/payments/proof", { method: "POST", body });
    };

    // Rejected submissions leave nothing behind, and do not touch an old empty row.
    for (const userId of [fromLead.studentUserId!, oldUser]) {
      for (const amount of [undefined, "", "0", "-5", "0.004", "0.009", "abc"])
        assert.equal((await submit(userId, amount)).status, 400, `amount ${amount}`);
      assert.equal((await submit(userId, "100", pdf, { paidOn: "2026-12-01" })).status, 400, "no UTR");
      assert.equal((await submit(userId, "100", pdf, { utr: "UTR-X" })).status, 400, "no payment date");
      assert.equal((await submit(userId, "100", pdf, { utr: "UTR-X", paidOn: "2999-01-01" })).status, 400, "future payment date");
      assert.equal((await submit(userId, "100", null)).status, 400, "no file");
      assert.equal((await submit(userId, "100", Buffer.alloc(0))).status, 415, "empty file");
      assert.equal((await submit(userId, "100", Buffer.from("not a receipt"))).status, 415, "wrong file");
    }
    assert.equal((await payments(fromLead.studentId)).length, 0);
    const [untouched] = await payments(oldStudent);
    assert.equal(Number(untouched?.amount), 0);
    assert.equal(untouched?.proofFileKey, "");

    // The empty row is not shown to Accounts or to the student.
    const list = async (query = "") => (await (await request(accounts, `organization/payments${query}`)).json() as { data: { payments: Array<{ id: string; amount: string }> } }).data.payments;
    const pendingCount = async () => (await (await request(accounts, "organization/payments/counts")).json() as { data: { PENDING: number } }).data.PENDING;
    assert.deepEqual(await list(), []);
    assert.deepEqual(await list("?status=PENDING"), []);
    assert.equal(await pendingCount(), 0);
    assert.equal((await request(accounts, "organization/payments?status=NOT_SUBMITTED")).status, 400);
    const portal = await (await request(oldUser, "student/me")).json() as { data: { payments: unknown[] } };
    assert.deepEqual(portal.data.payments, []);

    // The registration fee is paid through a receiving account, so a receipt without one is refused.
    const withoutAccount = await submit(oldUser, "100", pdf, undefined, "REGISTRATION");
    assert.equal(withoutAccount.status, 409);
    assert.equal(((await withoutAccount.json()) as { error: string }).error, "USE_PAYMENT_SECTION");

    // The smallest valid amount creates the payment.
    const first = await submit(fromLead.studentUserId!, "0.01");
    assert.equal(first.status, 201, await first.clone().text());
    const [created, ...extra] = await payments(fromLead.studentId);
    assert.equal(extra.length, 0);
    assert.equal(Number(created?.amount), 0.01);
    assert.equal(created?.status, "PENDING");

    // Two first uploads at the same moment share one payment and keep both proofs.
    const together = await Promise.all([submit(formUser, "100"), submit(formUser, "100")]);
    assert.deepEqual(together.map(({ status }) => status), [201, 201]);
    const shared = await payments(fromForm.studentId);
    assert.equal(shared.length, 1);
    assert.equal(shared[0]?._count.proofs, 2);

    // A UTR that another student already submitted is refused, whatever its letter case.
    const reusedUtr = await submit(oldUser, "250.50", pdf, { utr: `utr-${formUser}`, paidOn: "2026-12-01" });
    assert.equal(reusedUtr.status, 409);
    assert.equal(((await reusedUtr.json()) as { error: string }).error, "UTR_ALREADY_USED");

    // An old empty registration row is left alone. Accounts reviews registration payments only.
    assert.equal((await submit(oldUser, "250.50")).status, 201);
    const kept = await payments(oldStudent);
    assert.equal(kept.length, 2);
    assert.equal(kept.find(({ id }) => id === placeholderId)?.proofFileKey, "");
    assert.equal((await list("?status=PENDING")).length, 0);
    assert.equal(await pendingCount(), 0);

    // Accounts cannot approve an amount that would be stored as zero.
    const approve = await request(accounts, `organization/payments/${placeholderId}/verify`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision: "VERIFIED", utr: "TEST-UTR", amountPaid: 0.004, reason: "Test" }) });
    assert.equal(approve.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      for (const model of ["agentStudentImportRow", "agentStudentImportBatch", "notification", "auditLog", "paymentProof", "payment", "student", "agent", "lead", "branch", "roleGrant", "refreshToken", "user"])
        await tx[model].deleteMany({ where: model === "refreshToken" ? { user: where } : where });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
    if (countryId) await removeCountry(organizationId, countryId);
  }
});

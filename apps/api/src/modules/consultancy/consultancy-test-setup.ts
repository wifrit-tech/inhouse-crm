import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { PrismaPg } from "@prisma/adapter-pg";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { PrismaClient } from "../../generated/prisma/client.js";

/** Shared by the tests of the Consultancy, Documents and Admission Cell pages. Each test file runs in its own process and gets its own organizations. */
const databaseUrl = process.env.DATABASE_URL;
assert.ok(
  databaseUrl?.includes("/crm_permissions_test"),
  "API test DATABASE_URL must target crm_permissions_test",
);
const [
  { accessToken },
  { admissionRoleApiBoundary },
  { consultancyRouter },
  { errorHandler },
  { prisma },
  { studentStaffRouter },
  { documentRouter },
  { admissionCellRouter },
  { hardCopyRouter },
  { documentHandoverRouter },
  { studentRouter },
] = await Promise.all([
  import("../../lib/tokens.js"),
  import("../../middleware/admission-role-boundary.js"),
  import("./routes.js"),
  import("../../lib/errors.js"),
  import("../../lib/prisma.js"),
  import("../student/staff-routes.js"),
  import("../documents/routes.js"),
  import("../admission-cell/routes.js"),
  import("../hard-copies/routes.js"),
  import("../document-handovers/routes.js"),
  import("../student/routes.js"),
]);
const client = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});
export const orgA = randomUUID(),
  orgB = randomUUID();
const user = (organizationId: string, role: string) => ({
  id: randomUUID(),
  organizationId,
  role,
});
export const users = {
  admin: user(orgA, "CRM_ORGANIZATION_ADMIN"),
  accounts: user(orgA, "ACCOUNTS"),
  counsellor: user(orgA, "COUNSELLOR"),
  otherCounsellor: user(orgA, "COUNSELLOR"),
  officer: user(orgA, "ADMISSION"),
  student: user(orgA, "STUDENT"),
  foreignAdmin: user(orgB, "CRM_ORGANIZATION_ADMIN"),
};
export type Who = keyof typeof users;
const tokens = new Map<Who, string>();
/** All have completed their registration. mine: assigned to the counsellor. cancelled: also theirs. others: another counsellor's. direct: no lead. */
export const students = {
  mine: randomUUID(),
  cancelled: randomUUID(),
  others: randomUUID(),
  direct: randomUUID(),
};
export const samara = randomUUID(),
  kazan = randomUUID(),
  youtube = randomUUID();
export const branches = [randomUUID(), randomUUID()] as const;
const countryId = randomUUID(),
  stateId = randomUUID();

export const inOrg = <T>(
  organizationId: string,
  run: (tx: any) => Promise<T>,
) =>
  client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
      return run(tx);
    },
    { timeout: 20_000 },
  );

const app = express();
// The database allows a single INTERNAL workspace, so these SAAS test workspaces are presented as INTERNAL by default.
app.use((req, _res, next) => {
  Object.defineProperty(req, "workspaceType", {
    get: () => req.headers["x-test-workspace"] ?? "INTERNAL",
    set: () => undefined,
  });
  next();
});
app.use(express.json());
app.use(cookieParser());
app.use("/api", admissionRoleApiBoundary);
app.use("/api/organization/consultancy", consultancyRouter);
app.use("/api/organization/students", studentStaffRouter);
app.use("/api/organization/documents", documentRouter);
app.use("/api/organization/admission-cell", admissionCellRouter);
app.use("/api/organization/hard-copies", hardCopyRouter);
app.use("/api/organization/document-handovers", documentHandoverRouter);
app.use("/api/student", studentRouter);
app.use(errorHandler);
const server = app.listen(0);
const address = server.address();
assert.ok(address && typeof address !== "string");
const root = "/api/organization/consultancy";
/** A path is inside the module, unless it starts with /api. */
export const request = (
  who: Who,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(`http://127.0.0.1:${address.port}${path.startsWith("/api/") ? "" : root}${path}`, {
    method,
    headers: {
      Cookie: `crm_access=${encodeURIComponent(tokens.get(who)!)}`,
      ...(body && !(body instanceof FormData)
        ? { "content-type": "application/json" }
        : {}),
      ...headers,
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
export const call = async (...args: Parameters<typeof request>) => {
  const response = await request(...args);
  return {
    status: response.status,
    json: (await response.json().catch(() => null)) as any,
  };
};
/** The IDs of the students on a list, such as "/students?feeStatus=PENDING". */
export const listed = async (who: Who, path: string) => {
  const { status, json } = await call(who, "GET", path);
  assert.equal(status, 200, JSON.stringify(json));
  return json.data.map(({ studentId }: any) => studentId).sort();
};
export const ids = (...names: Array<keyof typeof students>) =>
  names.map((name) => students[name]).sort();
export const allow = (who: Who, permissions: readonly string[]) =>
  inOrg(orgA, (tx) =>
    tx.userPermission.createMany({
      data: permissions.map((permissionId) => ({
        id: randomUUID(),
        organizationId: orgA,
        userId: users[who].id,
        permissionId,
        effect: "ALLOW",
        grantedBy: users.admin.id,
      })),
    }),
  );
export const fee = (
  totalFee: string,
  currentTotalFee: string | null,
  extra: Record<string, unknown> = {},
) => ({ totalFee, currentTotalFee, requestId: randomUUID(), ...extra });
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("test image")]);
const DETAILS: Record<string, () => Record<string, string>> = {
  UPI: () => ({ utr: randomUUID() }),
  BANK_TRANSFER: () => ({ utr: randomUUID(), senderName: "Test Sender" }),
  CARD: () => ({ cardType: "DEBIT", cardLast4: "4242", approvalNumber: randomUUID().slice(0, 8) }),
  CHEQUE: () => ({ chequeNumber: String(100_000 + Math.floor(Math.random() * 900_000)), chequeDate: "2026-12-01", chequeBank: "Test Bank" }),
};
/**
 * The Cons Fee form as the screen sends it, with the details its mode needs. A field that is undefined is left out.
 * Without `files`, every mode but cash gets one.
 */
export const paymentBody = (fields: Record<string, string | undefined>, files?: File[]) => {
  const mode = fields.mode ?? "CASH", form = new FormData();
  const values = {
    paidAt: new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16), amount: "1000", mode, requestId: randomUUID(),
    receivedBy: "Test Cashier", narration: "Fee part", ...DETAILS[mode]?.(), ...fields,
  };
  for (const [key, value] of Object.entries(values)) if (value !== undefined) form.append(key, value);
  for (const item of files ?? (mode === "CASH" ? [] : [new File([new Uint8Array(PNG)], "slip.png")])) form.append("files", item);
  return form;
};
before(async () => {
  await client.country.create({
    data: {
      id: countryId,
      name: `Test ${countryId}`,
      isoCode: countryId.slice(0, 8),
    },
  });
  await client.state.create({
    data: { id: stateId, countryId, name: `Test ${stateId}`, stateCode: "CF" },
  });
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      await tx.organization.create({
        data: {
          id: organizationId,
          name: organizationId,
          slug: `consultancy-${organizationId}`,
          workspaceType: "SAAS",
        },
      });
      for (const [name, member] of Object.entries(users).filter(
        ([, item]) => item.organizationId === organizationId,
      )) {
        const familyId = randomUUID();
        await tx.user.create({
          data: {
            id: member.id,
            organizationId,
            email: `${member.id}@test.invalid`,
            name,
            role: member.role,
            status: "ACTIVE",
            mustChangePassword: false,
          },
        });
        await tx.refreshToken.create({
          data: {
            id: randomUUID(),
            userId: member.id,
            familyId,
            tokenHash: randomUUID(),
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        });
        tokens.set(
          name as Who,
          accessToken({
            userId: member.id,
            organizationId,
            role: member.role as never,
            sessionId: familyId,
          }),
        );
      }
      // As after the migration: only the Organization Admin holds these permissions through a role. payments:write opens Refunds.
      await tx.roleGrant.createMany({
        data: [...CONSULTANCY_PERMISSIONS, "payments:write"].map((permission) => ({
          id: randomUUID(),
          organizationId,
          role: "CRM_ORGANIZATION_ADMIN",
          permission,
          scope: "ALL",
        })),
      });
    });
  await inOrg(orgA, async (tx) => {
    for (const [i, id] of branches.entries())
      await tx.branch.create({
        data: {
          id,
          organizationId: orgA,
          stateId,
          branchName: `Branch ${i + 1}`,
          branchCode: `C-${id.slice(0, 6)}`,
          branchNumber: i + 1,
        },
      });
    await tx.college.createMany({
      data: [
        {
          id: samara,
          organizationId: orgA,
          name: "Samara University",
          city: "Samara",
          country: "Russia",
        },
        {
          id: kazan,
          organizationId: orgA,
          name: "Kazan University",
          city: "Kazan",
          country: "Kazakhstan",
        },
      ],
    });
    await tx.leadSource.create({
      data: {
        id: youtube,
        organizationId: orgA,
        name: "Youtube Ishita",
        code: "YT",
      },
    });
    const create = async (
      name: keyof typeof students,
      branchId: string,
      createdAt: string,
      assignee?: string,
      extra = {},
    ) => {
      const id = students[name],
        leadId = assignee ? randomUUID() : null;
      if (leadId)
        await tx.lead.create({
          data: {
            id: leadId,
            organizationId: orgA,
            ownerId: users.admin.id,
            assignedToId: assignee,
            name,
            sourceId: name === "mine" ? youtube : null,
          },
        });
      await tx.student.create({
        data: {
          id,
          organizationId: orgA,
          leadId,
          branchId,
          stateId,
          fullName: `Student ${name}`,
          fatherName: `Father ${name}`,
          phone: "9000000000",
          registrationNo: id,
          registrationId: `REG-${id.slice(0, 8)}`,
          createdAt: new Date(createdAt),
          registrationCompletedAt: new Date(createdAt),
          ...extra,
        },
      });
    };
    await create(
      "mine",
      branches[0],
      "2026-07-19T19:00:00Z",
      users.counsellor.id,
    );
    await create(
      "cancelled",
      branches[0],
      "2026-07-01T06:00:00Z",
      users.counsellor.id,
      {
        cancelledAt: new Date(),
        cancelledById: users.admin.id,
        cancelReason: "Changed mind",
      },
    );
    await create(
      "others",
      branches[1],
      "2026-06-01T06:00:00Z",
      users.otherCounsellor.id,
    );
    await create("direct", branches[1], "2026-05-01T06:00:00Z");
    for (const [studentId, collegeId, preference] of [
      [students.mine, samara, 1],
      [students.mine, kazan, 2],
      [students.others, kazan, 1],
    ] as const)
      await tx.collegeApplication.create({
        data: {
          id: randomUUID(),
          organizationId: orgA,
          studentId,
          collegeId,
          preference,
          slug: `cons-${randomUUID()}`,
        },
      });
    // Accounts approved 10,000 although 9,000 was submitted. The approved amount counts.
    await tx.payment.create({
      data: {
        id: randomUUID(),
        organizationId: orgA,
        studentId: students.mine,
        stage: "REGISTRATION",
        amount: 9000,
        amountPaid: 10000,
        proofFileKey: "test",
        attemptNo: 1,
        status: "VERIFIED",
      },
    });
    await tx.payment.create({
      data: {
        id: randomUUID(),
        organizationId: orgA,
        studentId: students.mine,
        stage: "REGISTRATION",
        amount: 500,
        proofFileKey: "test",
        attemptNo: 2,
        status: "REJECTED",
      },
    });
  });
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, async (tx) => {
      const where = { organizationId };
      // Reversals point to the entries they reverse.
      await tx.consultancyEntry.deleteMany({ where: { ...where, type: "REVERSAL" } });
      for (const model of [
        "auditLog",
        "notification",
        "consultancyEntry",
        "consultancyLedger",
        "consultancyRemark",
        "consultancyAccount",
        "consultancyReceiptCounter",
        "paymentLink",
        "paymentAttempt",
        "paymentReceivingAccount",
        "paymentProof",
        "studentUpdate",
        "studentRefund",
        "payment",
        "studentDocumentEvent",
        "studentDocument",
        "lookupValue",
        "collegeApplication",
        "student",
        "lead",
        "leadSource",
        "branch",
        "college",
        "userPermission",
        "roleGrant",
        "refreshToken",
        "user",
      ])
        await tx[model].deleteMany({
          where: model === "refreshToken" ? { user: where } : where,
        });
      await tx.organization.deleteMany({ where: { id: organizationId } });
    });
  // Another test running at the same time may have picked this state. Wait until it has cleaned up.
  for (let attempt = 1; ; attempt += 1)
    try {
      await client.state.delete({ where: { id: stateId } });
      await client.country.delete({ where: { id: countryId } });
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2003" || attempt === 40)
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  await client.$disconnect();
  await prisma.$disconnect();
});

import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { randomUUID } from "node:crypto";
import {
  HARD_COPY_SOFT_COPIES,
  istDay,
  type DocumentVerification,
  type HardCopyDocument,
} from "@crm/shared";
import {
  allow,
  call,
  inOrg,
  kazan,
  orgA,
  orgB,
  samara,
  students,
  users,
  type Who,
} from "../consultancy/consultancy-test-setup.js";

export const ROOT = "/api/organization/hard-copies";
export const LEADS = "leads:read",
  VIEW = "hard-copies:read",
  MANAGE = "hard-copies:manage",
  EXPORT = "hard-copies:export";
export const ALL = [LEADS, VIEW, MANAGE, EXPORT];
export type Student = keyof typeof students;

/** Every route, with all the permissions it needs. */
export const ROUTES: Record<string, string[]> = {
  "GET /": [LEADS, VIEW],
  "GET /stats": [LEADS, VIEW],
  "GET /summary": [LEADS, VIEW],
  "GET /reference-data": [LEADS, VIEW],
  "GET /export": [LEADS, VIEW, EXPORT],
  "GET /students/:studentId": [LEADS, VIEW],
  "POST /students/:studentId/receive": [LEADS, VIEW, MANAGE],
  "POST /students/:studentId/remove": [LEADS, VIEW, MANAGE],
};
export const today = istDay(new Date());
export const dayFrom = (days: number) =>
  istDay(new Date(Date.now() + days * 86_400_000));

export const setPermissions = async (who: Who, ...permissions: string[]) => {
  await inOrg(orgA, (tx) =>
    tx.userPermission.deleteMany({
      where: { organizationId: orgA, userId: users[who].id },
    }),
  );
  await allow(who, permissions);
};
/** Permissions through the role, which is the only way to a scope other than ALL. */
export const setRoleScopes = (role: string, scopes: Record<string, string>) =>
  inOrg(orgA, async (tx) => {
    await tx.roleGrant.deleteMany({
      where: { organizationId: orgA, role, permission: { in: ALL } },
    });
    await tx.roleGrant.createMany({
      data: Object.entries(scopes).map(([permission, scope]) => ({
        id: randomUUID(),
        organizationId: orgA,
        role,
        permission,
        scope,
      })),
    });
  });
/** Without a body or format, a route that lets the person in answers 200, 400 or 404 and changes nothing. */
export const opened = async (who: Who, headers = {}) => {
  const routes = Object.keys(ROUTES);
  const statuses = await Promise.all(
    routes.map(async (route) => {
      const [method, path] = route.split(" ") as [string, string];
      return (
        await call(
          who,
          method,
          // As the page calls it, without a slash at the end. The Admission boundary allows exact paths only.
          ROOT + path.replace(/^\/$/, "").replace(":studentId", students.mine),
          undefined,
          headers,
        )
      ).status;
    }),
  );
  assert.ok(
    statuses.every((status) => status < 500),
    JSON.stringify(statuses),
  );
  return routes.filter((_, i) => statuses[i] !== 403);
};
export const list = async (who: Who, query = "") => {
  const { status, json } = await call(
    who,
    "GET",
    `${ROOT}?pageSize=100${query}`,
  );
  assert.equal(status, 200, JSON.stringify(json));
  return json as { data: any[]; meta: any };
};
export const shown = async (who: Who, query = "") =>
  (await list(who, query)).data.map(({ studentId }) => studentId).sort();
/** The cards, after checking that each number is the total of its list. */
export const stats = async (who: Who = "admin") => {
  const numbers = await ok(call(who, "GET", `${ROOT}/stats`));
  for (const [query, value] of [
    ["", numbers.total],
    ["&status=RECEIVED", numbers.received],
    ["&status=NOT_RECEIVED", numbers.notReceived],
    ["&status=CANCELLED", numbers.cancelled],
  ] as const)
    assert.equal((await list(who, query)).meta.total, value, `${who} ${query}`);
  assert.equal(numbers.received + numbers.notReceived, numbers.total);
  return numbers as Record<"total" | "received" | "notReceived" | "handedOver" | "cancelled", number>;
};
export const detail = async (student: Student, who: Who = "admin") => {
  const { status, json } = await call(
    who,
    "GET",
    `${ROOT}/students/${students[student]}`,
  );
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
export const receive = (
  student: Student,
  documents: readonly HardCopyDocument[],
  extra: Record<string, unknown> = {},
  who: Who = "admin",
) =>
  call(who, "POST", `${ROOT}/students/${students[student]}/receive`, {
    receivedOn: today,
    rackCollegeId: student === "others" ? kazan : samara,
    documents,
    ...extra,
  });
export const remove = (
  student: Student,
  document: HardCopyDocument,
  extra: Record<string, unknown> = {},
  who: Who = "admin",
) =>
  call(who, "POST", `${ROOT}/students/${students[student]}/remove`, {
    document,
    reason: "Ticked for the wrong student",
    ...extra,
  });
export const ok = async (reply: Promise<{ status: number; json: any }>) => {
  const { status, json } = await reply;
  assert.equal(status, 200, JSON.stringify(json));
  return json.data;
};
export const refused = async (
  reply: Promise<{ status: number; json: any }>,
  status: number,
  code: string,
) => {
  const answer = await reply;
  assert.deepEqual(
    [answer.status, answer.json.code ?? answer.json.error],
    [status, code],
    JSON.stringify(answer.json),
  );
  return answer.json.message as string;
};
export const clear = () =>
  inOrg(orgA, (tx) =>
    tx.hardCopyReceipt.deleteMany({ where: { organizationId: orgA } }),
  );
export const withUs = (student: Student) =>
  inOrg<any[]>(orgA, (tx) =>
    tx.hardCopyReceipt.findMany({
      where: { studentId: students[student], removedAt: null },
    }),
  );

const types = new Map<string, string>();
/** Replaces the current soft copy of a type. Null leaves the student without one. */
export const softCopy = (
  student: Student,
  code: string,
  verification: DocumentVerification | null,
  extra: Record<string, unknown> = {},
) =>
  inOrg(orgA, async (tx) => {
    await tx.studentDocument.deleteMany({
      where: { studentId: students[student], docTypeId: types.get(code)! },
    });
    if (verification)
      await tx.studentDocument.create({
        data: {
          id: randomUUID(),
          organizationId: orgA,
          studentId: students[student],
          docTypeId: types.get(code)!,
          kind: "UPLOAD",
          version: 1,
          fileKey: "test",
          fileName: `${code}.png`,
          mimeType: "image/png",
          uploadedById: users.student.id,
          verification,
          ...extra,
        },
      });
  });
export const verifyAll = async (...names: Student[]) => {
  for (const student of names)
    for (const code of Object.values(HARD_COPY_SOFT_COPIES).flat())
      await softCopy(student, code, "VERIFIED");
};

/** Document types, the Admin's permissions and verified soft copies. Call it first in the test of each file. */
export const prepareHardCopies = async (t: TestContext) => {
  // The shared setup deletes the users and students after this, which these rows would block.
  t.after(async () => {
    await clear();
    await inOrg(orgA, async (tx) => {
      await tx.teamMember.deleteMany({ where: { organizationId: orgA } });
      await tx.team.deleteMany({ where: { organizationId: orgA } });
    });
  });
  await inOrg(orgA, async (tx) => {
    for (const [sortOrder, code] of Object.values(HARD_COPY_SOFT_COPIES)
      .flat()
      .entries()) {
      types.set(code, randomUUID());
      await tx.lookupValue.create({
        data: {
          id: types.get(code),
          organizationId: orgA,
          category: "student_document_type",
          code,
          label: `Label ${code}`,
          sortOrder,
        },
      });
    }
  });
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, (tx) =>
      tx.roleGrant.createMany({
        data: ALL.map((permission) => ({
          id: randomUUID(),
          organizationId,
          role: "CRM_ORGANIZATION_ADMIN",
          permission,
          scope: "ALL",
        })),
      }),
    );
  await verifyAll("mine", "others", "direct", "cancelled");
};

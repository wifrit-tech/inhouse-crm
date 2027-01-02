import assert from "node:assert/strict";
import test from "node:test";
import { HARD_COPY_PERMISSIONS } from "@crm/shared";
import { randomUUID } from "node:crypto";
import { tenantTransaction } from "../../lib/prisma.js";
import {
  branches,
  call,
  ids,
  inOrg,
  kazan,
  orgA,
  samara,
  students,
  users,
  type Who,
} from "../consultancy/consultancy-test-setup.js";
import { leadScopeWhere } from "../leads/service.js";
import { hardCopyRouter } from "./routes.js";
import {
  ROOT,
  LEADS,
  VIEW,
  MANAGE,
  EXPORT,
  ALL,
  ROUTES,
  setPermissions,
  setRoleScopes,
  opened,
  list,
  shown,
  receive,
  remove,
  refused,
  type Student,
  prepareHardCopies,
} from "./hard-copies-test-setup.js";

test("Hard Copy: who sees what", async (t) => {
  await prepareHardCopies(t);

  await t.test(
    "the list of routes is complete, and there are three permissions",
    () => {
      const routes = (hardCopyRouter as any).stack.flatMap(({ route }: any) =>
        route
          ? Object.keys(route.methods).map(
              (method) => `${method.toUpperCase()} ${route.path}`,
            )
          : [],
      );
      assert.deepEqual(routes.sort(), Object.keys(ROUTES).sort());
      assert.deepEqual(
        [...HARD_COPY_PERMISSIONS].sort(),
        [VIEW, MANAGE, EXPORT].sort(),
      );
    },
  );

  await t.test(
    "nobody gets in without leads:read and the permission of the route, whatever the role",
    async () => {
      assert.deepEqual(await opened("admin"), Object.keys(ROUTES));
      for (const who of ["accounts", "counsellor", "officer"] as const) {
        for (const held of [
          [],
          [LEADS],
          [VIEW],
          [VIEW, MANAGE, EXPORT],
          [LEADS, MANAGE, EXPORT],
          [LEADS, VIEW],
          [LEADS, VIEW, MANAGE],
          [LEADS, VIEW, EXPORT],
          ALL,
        ]) {
          await setPermissions(who, ...held);
          const expected = Object.entries(ROUTES)
            .filter(([, needed]) =>
              needed.every((permission) => held.includes(permission)),
            )
            .map(([route]) => route);
          assert.deepEqual(
            await opened(who),
            expected,
            `${who} with ${held.join(" and ") || "nothing"}`,
          );
        }
        await setPermissions(who);
      }
    },
  );

  await t.test(
    "the Admin also needs the grants, and the permissions of the Documents module open nothing",
    async () => {
      await setRoleScopes("CRM_ORGANIZATION_ADMIN", { [LEADS]: "ALL" });
      assert.deepEqual(await opened("admin"), []);
      await setRoleScopes(
        "CRM_ORGANIZATION_ADMIN",
        Object.fromEntries(ALL.map((permission) => [permission, "ALL"])),
      );
      await setPermissions(
        "accounts",
        LEADS,
        "documents:read",
        "documents:verify-1",
        "documents:verify-2",
        "documents:export",
      );
      assert.deepEqual(await opened("accounts"), []);
      await setPermissions("accounts");
    },
  );

  await t.test(
    "a SAAS workspace, students and another organization are refused",
    async () => {
      assert.deepEqual(
        await opened("admin", { "x-test-workspace": "SAAS" }),
        [],
      );
      await setPermissions("student", ...ALL);
      assert.deepEqual(await opened("student"), []);
      await setPermissions("student");
      assert.deepEqual(await shown("foreignAdmin"), []);
      for (const path of [`${ROOT}/students/${students.mine}`])
        assert.equal((await call("foreignAdmin", "GET", path)).status, 404);
      await refused(
        receive("mine", ["PASSPORT"], {}, "foreignAdmin"),
        404,
        "NOT_FOUND",
      );
      await refused(
        remove("mine", "PASSPORT", {}, "foreignAdmin"),
        404,
        "NOT_FOUND",
      );
    },
  );

  await t.test(
    "everybody sees exactly the students whose leads they see in the CRM",
    async () => {
      const team = randomUUID();
      await inOrg(orgA, async (tx) => {
        // mine is in the first branch and others in the second, as their students are. Accounts owns no lead at first.
        const leadOf = async (student: Student) =>
          (
            await tx.student.findUniqueOrThrow({
              where: { id: students[student] },
            })
          ).leadId;
        await tx.lead.update({
          where: { id: await leadOf("mine") },
          data: { branchId: branches[0] },
        });
        await tx.lead.update({
          where: { id: await leadOf("others") },
          data: { branchId: branches[1] },
        });
        await tx.team.create({
          data: { id: team, organizationId: orgA, name: "Team" },
        });
      });
      /** The list, each popup and each save must agree with each other and with the rule of the leads. */
      const sees = async (who: Who, message: string, ...names: Student[]) => {
        const expected = ids(...names);
        assert.deepEqual(await shown(who), expected, message);
        for (const student of ["mine", "others", "direct"] as const) {
          const status = names.includes(student) ? 200 : 404;
          assert.equal(
            (await call(who, "GET", `${ROOT}/students/${students[student]}`))
              .status,
            status,
            `${message}: popup of ${student}`,
          );
          // Nothing to save, so a person who reaches the student gets a 400 and nothing changes.
          assert.equal(
            (
              await receive(
                student,
                [],
                {
                  rackCollegeId:
                    student === "direct"
                      ? null
                      : student === "others"
                        ? kazan
                        : samara,
                },
                who,
              )
            ).status,
            status === 200 ? 400 : 404,
            `${message}: save for ${student}`,
          );
          assert.equal(
            (await remove(student, "PASSPORT", {}, who)).status,
            status === 200 ? 409 : 404,
            `${message}: remove for ${student}`,
          );
        }
        const leads = await tenantTransaction(orgA, async (tx) => {
          const role = await tx.roleGrant.findFirst({
            where: {
              organizationId: orgA,
              role: users[who].role as never,
              permission: LEADS,
            },
          });
          const allowed = await tx.userPermission.findFirst({
            where: {
              organizationId: orgA,
              userId: users[who].id,
              permissionId: LEADS,
            },
          });
          const scope = allowed ? "ALL" : role!.scope;
          return tx.student.findMany({
            where: {
              organizationId: orgA,
              cancelledAt: null,
              lead: {
                is: await leadScopeWhere(tx, {
                  organizationId: orgA,
                  userId: users[who].id,
                  workspaceType: "INTERNAL",
                  scope,
                }),
              },
            },
            select: { id: true },
          });
        });
        assert.deepEqual(
          leads.map(({ id }) => id).sort(),
          expected.filter((id) => id !== students.direct),
          `${message}: same as the leads`,
        );
      };
      const manage = (who: Who | null, isActive = true) =>
        inOrg(orgA, (tx) =>
          tx.branch.update({
            where: { id: branches[1] },
            data: { managerId: who && users[who].id, isActive },
          }),
        );
      const everything = (scope: string) =>
        Object.fromEntries(ALL.map((permission) => [permission, scope]));

      await sees("admin", "Admin", "mine", "others", "direct");
      await setPermissions("counsellor", ...ALL);
      await sees("counsellor", "counsellor", "mine");
      await manage("counsellor");
      await sees(
        "counsellor",
        "counsellor who manages a branch",
        "others",
        "direct",
      );
      await setPermissions("counsellor");

      await setRoleScopes("ACCOUNTS", everything("ALL"));
      await sees("accounts", "scope ALL", "mine", "others", "direct");
      await manage("accounts");
      await sees("accounts", "branch manager", "others", "direct");
      await manage("accounts", false);
      await sees(
        "accounts",
        "manager of a branch that is switched off",
        "mine",
        "others",
        "direct",
      );
      await manage(null);

      await setRoleScopes("ACCOUNTS", everything("SELF"));
      await sees("accounts", "scope SELF without leads");
      const own = (student: Student, ownerId: string) =>
        inOrg(orgA, async (tx) =>
          tx.lead.update({
            where: {
              id: (
                await tx.student.findUniqueOrThrow({
                  where: { id: students[student] },
                })
              ).leadId,
            },
            data: { ownerId },
          }),
        );
      await own("others", users.accounts.id);
      await sees("accounts", "scope SELF as the owner", "others");
      await own("others", users.admin.id);

      await setRoleScopes("ACCOUNTS", everything("TEAM"));
      await sees("accounts", "scope TEAM without a team");
      await inOrg(orgA, (tx) =>
        tx.teamMember.createMany({
          data: (["accounts", "counsellor"] as const).map((who) => ({
            teamId: team,
            organizationId: orgA,
            userId: users[who].id,
          })),
        }),
      );
      await sees("accounts", "scope TEAM", "mine");

      // A wide Hard Copy permission never shows more than the CRM, and a narrow one narrows it.
      await setRoleScopes("ACCOUNTS", {
        ...everything("ALL"),
        [LEADS]: "SELF",
      });
      await sees("accounts", "leads SELF, Hard Copy ALL");
      await setRoleScopes("ACCOUNTS", {
        ...everything("SELF"),
        [LEADS]: "ALL",
      });
      assert.deepEqual(
        await shown("accounts"),
        [],
        "leads ALL, Hard Copy SELF",
      );
      await setRoleScopes("ACCOUNTS", {});
    },
  );

  await t.test(
    "the filters offer only names of students the person sees",
    async () => {
      await setPermissions("counsellor", LEADS, VIEW);
      const { branches: found, colleges } = (
        await call("counsellor", "GET", `${ROOT}/reference-data`)
      ).json.data;
      assert.deepEqual(
        [found.map(({ id }: any) => id), colleges.map(({ id }: any) => id)],
        [[branches[0]], [kazan, samara]],
      );
      await setPermissions("counsellor");
    },
  );
});

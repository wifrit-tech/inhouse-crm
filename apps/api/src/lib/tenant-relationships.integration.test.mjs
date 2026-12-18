import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;

test("tenant relationships and RLS isolate two organizations", async () => {
  assert.ok(databaseUrl, "DATABASE_URL is required");
  const parsedUrl = new URL(databaseUrl);
  assert.ok(
    ["localhost", "127.0.0.1", "::1"].includes(parsedUrl.hostname),
    "This integration test only runs against a local PostgreSQL database",
  );

  const client = new pg.Client({ connectionString: databaseUrl });
  const role = `crm_rls_test_${randomUUID().replaceAll("-", "")}`;
  const suffix = randomUUID().replaceAll("-", "");
  const ids = Object.fromEntries(
    [
      "orgA",
      "orgB",
      "userA",
      "userB",
      "leadA",
      "leadB",
      "roleA",
      "roleB",
      "teamA",
      "teamB",
      "country",
      "state",
      "branchA",
      "branchB",
      "contactA",
      "contactB",
      "pipelineA",
      "pipelineB",
      "stageA",
      "stageB",
      "dealA",
      "dealB",
      "ruleA",
      "ruleB",
      "executionA",
      "executionB",
      "auditA",
      "auditB",
      "notificationA",
      "notificationB",
    ].map((key) => [key, `${key}_${suffix}`]),
  );

  await client.connect();
  try {
    const [{ rolsuper }] = (
      await client.query(
        `SELECT rolsuper FROM pg_roles WHERE rolname = current_user`,
      )
    ).rows;
    assert.equal(
      rolsuper,
      true,
      "Local test setup needs a database administrator to create a temporary test role",
    );
    await client.query(`CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    await client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${role}"`,
    );

    await client.query("BEGIN");
    const now = new Date();
    for (const [key, name] of [
      ["orgA", "Org A"],
      ["orgB", "Org B"],
    ])
      await client.query(
        `INSERT INTO "Organization" (id,name,slug,"updatedAt") VALUES ($1,$2,$3,$4)`,
        [ids[key], name, `${key}_${suffix}`, now],
      );
    for (const [org, user, email, name] of [
      [ids.orgA, ids.userA, `a_${suffix}@test.invalid`, "User A"],
      [ids.orgB, ids.userB, `b_${suffix}@test.invalid`, "User B"],
    ])
      await client.query(
        `INSERT INTO "User" (id,"organizationId",email,name,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$5)`,
        [user, org, email, name, now],
      );
    for (const [org, user, lead] of [
      [ids.orgA, ids.userA, ids.leadA],
      [ids.orgB, ids.userB, ids.leadB],
    ])
      await client.query(
        `INSERT INTO "Lead" (id,"organizationId","ownerId",name,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$5)`,
        [lead, org, user, `Lead ${org}`, now],
      );
    for (const [org, roleId, code] of [
      [ids.orgA, ids.roleA, `a_${suffix}`],
      [ids.orgB, ids.roleB, `b_${suffix}`],
    ])
      await client.query(
        `INSERT INTO "CustomRole" (id,"organizationId",name,code,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$5)`,
        [roleId, org, code, code, now],
      );
    for (const [org, team] of [
      [ids.orgA, ids.teamA],
      [ids.orgB, ids.teamB],
    ])
      await client.query(
        `INSERT INTO "Team" (id,"organizationId",name) VALUES ($1,$2,$3)`,
        [team, org, team],
      );

    await client.query(
      `INSERT INTO "Country" (id,name,"isoCode","createdAt","updatedAt") VALUES ($1,'Test country',$2,$3,$3)`,
      [ids.country, `T${suffix.slice(0, 2)}`, now],
    );
    await client.query(
      `INSERT INTO "State" (id,"countryId",name,"stateCode","createdAt","updatedAt") VALUES ($1,$2,'Test state',$3,$4,$4)`,
      [ids.state, ids.country, `S${suffix.slice(0, 2)}`, now],
    );
    for (const [org, branch] of [
      [ids.orgA, ids.branchA],
      [ids.orgB, ids.branchB],
    ])
      await client.query(
        `INSERT INTO "Branch" (id,"organizationId","stateId","branchName","branchCode","createdAt","updatedAt") VALUES ($1,$2,$3,$1,$1,$4,$4)`,
        [branch, org, ids.state, now],
      );
    for (const [org, user, contact] of [
      [ids.orgA, ids.userA, ids.contactA],
      [ids.orgB, ids.userB, ids.contactB],
    ])
      await client.query(
        `INSERT INTO "Contact" (id,"organizationId","ownerId",name,"createdAt","updatedAt") VALUES ($1,$2,$3,$1,$4,$4)`,
        [contact, org, user, now],
      );
    for (const [org, pipeline, stage] of [
      [ids.orgA, ids.pipelineA, ids.stageA],
      [ids.orgB, ids.pipelineB, ids.stageB],
    ]) {
      await client.query(
        `INSERT INTO "SalesPipeline" (id,"organizationId",name) VALUES ($1,$2,$1)`,
        [pipeline, org],
      );
      await client.query(
        `INSERT INTO "DealStage" (id,"pipelineId",name,code,"sortOrder") VALUES ($1,$2,$1,$1,1)`,
        [stage, pipeline],
      );
    }
    for (const [org, rule, execution, audit, notification, user] of [
      [
        ids.orgA,
        ids.ruleA,
        ids.executionA,
        ids.auditA,
        ids.notificationA,
        ids.userA,
      ],
      [
        ids.orgB,
        ids.ruleB,
        ids.executionB,
        ids.auditB,
        ids.notificationB,
        ids.userB,
      ],
    ]) {
      await client.query(
        `INSERT INTO "AutomationRule" (id,"organizationId",name,trigger,configuration) VALUES ($1,$2,$1,'TEST','{}'::jsonb)`,
        [rule, org],
      );
      await client.query(
        `INSERT INTO "AutomationExecution" (id,"ruleId","organizationId") VALUES ($1,$2,$3)`,
        [execution, rule, org],
      );
      await client.query(
        `INSERT INTO "AuditLog" (id,"organizationId","actorUserId",action) VALUES ($1,$2,$3,'test')`,
        [audit, org, user],
      );
      await client.query(
        `INSERT INTO "Notification" (id,"organizationId","userId",type,payload) VALUES ($1,$2,$3,'TEST','{}'::jsonb)`,
        [notification, org, user],
      );
    }

    await client.query(`SET LOCAL ROLE "${role}"`);
    const roleCheck = await client.query(
      `SELECT r.rolsuper,r.rolbypassrls FROM pg_roles r WHERE r.rolname=current_user`,
    );
    assert.deepEqual(roleCheck.rows, [
      { rolsuper: false, rolbypassrls: false },
    ]);
    await client.query(`SELECT set_config('app.organization_id',$1,true)`, [
      ids.orgA,
    ]);

    const expectWriteRejected = async (
      sql,
      values,
      label = "Cross-tenant write must be rejected",
    ) => {
      await client.query("SAVEPOINT rejected_write");
      try {
        await assert.rejects(
          typeof sql === "function" ? sql() : client.query(sql, values),
          label,
        );
      } finally {
        await client.query("ROLLBACK TO SAVEPOINT rejected_write");
        await client.query("RELEASE SAVEPOINT rejected_write");
      }
    };

    await expectWriteRejected(
      `INSERT INTO "TeamMember" ("teamId","userId","organizationId") VALUES ($1,$2,$3)`,
      [ids.teamA, ids.userB, ids.orgA],
    );
    await expectWriteRejected(
      `UPDATE "User" SET "customRoleId"=$1 WHERE id=$2`,
      [ids.roleB, ids.userA],
    );
    const insertDeal = (fields) =>
      client.query(
        `INSERT INTO "Deal" (id,"organizationId","ownerId",title,amount,"contactId","branchId","pipelineId","stageId","createdAt","updatedAt") VALUES ($1,$2,$3,'test',1,$4,$5,$6,$7,$8,$8)`,
        [
          `deal_${randomUUID()}`,
          ids.orgA,
          fields.owner ?? ids.userA,
          fields.contact ?? null,
          fields.branch ?? null,
          fields.pipeline ?? null,
          fields.stage ?? null,
          now,
        ],
      );
    for (const [label, fields] of [
      ["owner", { owner: ids.userB }],
      ["contact", { contact: ids.contactB }],
      ["branch", { branch: ids.branchB }],
      ["pipeline", { pipeline: ids.pipelineB }],
      ["stage", { pipeline: ids.pipelineA, stage: ids.stageB }],
    ])
      await expectWriteRejected(
        () => insertDeal(fields),
        undefined,
        `Deal ${label} cross-tenant reference must be rejected`,
      );
    await expectWriteRejected(
      `INSERT INTO "Company" (id,"organizationId","ownerId",name,"createdAt","updatedAt") VALUES ($1,$2,$3,'test',$4,$4)`,
      [`company_${suffix}`, ids.orgA, ids.userB, now],
    );
    await expectWriteRejected(
      `INSERT INTO "Task" (id,"organizationId","ownerId",title,"createdAt","updatedAt") VALUES ($1,$2,$3,'test',$4,$4)`,
      [`task_${suffix}`, ids.orgA, ids.userB, now],
    );
    await expectWriteRejected(
      `INSERT INTO "AuditLog" (id,"organizationId","actorUserId",action) VALUES ($1,$2,$3,'test')`,
      [`audit_cross_${suffix}`, ids.orgA, ids.userB],
    );
    await expectWriteRejected(
      `INSERT INTO "AutomationExecution" (id,"ruleId","organizationId") VALUES ($1,$2,$3)`,
      [`execution_cross_${suffix}`, ids.ruleB, ids.orgA],
    );
    await expectWriteRejected(
      `INSERT INTO "Notification" (id,"organizationId","userId",type,payload) VALUES ($1,$2,$3,'TEST','{}'::jsonb)`,
      [`notification_cross_${suffix}`, ids.orgA, ids.userB],
    );

    for (const [table, ownId] of [
      ["Lead", ids.leadA],
      ["Notification", ids.notificationA],
      ["AuditLog", ids.auditA],
      ["AutomationExecution", ids.executionA],
    ]) {
      const rows = await client.query(`SELECT id FROM "${table}"`);
      assert.deepEqual(
        rows.rows.map((row) => row.id),
        [ownId],
        `${table} query without a tenant filter must return only Org A rows`,
      );
    }
    const crossTenantLead = await client.query(
      `SELECT id FROM "Lead" WHERE id=$1`,
      [ids.leadB],
    );
    assert.deepEqual(crossTenantLead.rows, [], "A real Org B lead must not be readable under Org A RLS context");
    const update = await client.query(
      `UPDATE "Notification" SET "readAt"=NOW() WHERE "readAt" IS NULL`,
    );
    assert.equal(
      update.rowCount,
      1,
      "unfiltered update must affect only Org A's notification",
    );
    await client.query("ROLLBACK");
  } finally {
    try {
      await client.query("ROLLBACK");
    } catch {}
    try {
      await client.query(`DROP ROLE IF EXISTS "${role}"`);
    } catch {}
    await client.end();
  }
});

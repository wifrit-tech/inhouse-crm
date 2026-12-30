import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelLeadFollowUpSchema,
  completeLeadFollowUpSchema,
  createLeadFollowUpSchema,
  createLeadNoteSchema,
  listLeadFollowUpsQuerySchema,
  leadFollowUpActionSchema,
  rescheduleLeadFollowUpSchema,
} from "@crm/shared";
import {
  addLeadNoteInTransaction,
  cancelLeadFollowUpInTransaction,
  completeLeadFollowUpInTransaction,
  createAssignedLeadFollowUpInTransaction,
  leadScopeWhere,
  listLeadFollowUpsInTransaction,
  scheduleLeadFollowUpInTransaction,
  rescheduleLeadFollowUpInTransaction,
  type RequestActor,
} from "./service.js";
import { LeadApiError } from "./http.js";

const actor = (scope: RequestActor["scope"] = "ALL"): RequestActor => ({
  organizationId: "org-a",
  userId: "user-a",
  workspaceType: "SAAS",
  scope,
});

const makeLead = (lifecycleStatus = "NEW") => ({
  id: "lead-a",
  organizationId: "org-a",
  ownerId: "user-a",
  assignedToId: "user-a" as string | null,
  lifecycleStatus,
  nextFollowUpAt: null as Date | null,
  deletedAt: null,
});

const makeFollowUp = (
  id: string,
  scheduledAt: Date,
  overrides: Record<string, unknown> = {},
) => ({
  id,
  organizationId: "org-a",
  leadId: "lead-a",
  employeeId: "user-a",
  createdById: "user-a",
  scheduledAt,
  status: "PENDING",
  outcome: null as string | null,
  type: "CALL",
  callOutcome: "CALL_PICKUP",
  outcomeReason: null,
  notes: null,
  completedAt: null as Date | null,
  ...overrides,
});

const makeTx = (options: {
  lead?: ReturnType<typeof makeLead>;
  followUps?: ReturnType<typeof makeFollowUp>[];
  leadVisible?: boolean;
} = {}) => {
  const lead = options.lead ?? makeLead();
  const followUps = options.followUps ?? [];
  const calls = {
    leadReads: [] as Array<Record<string, unknown>>,
    followUpWhere: [] as Array<Record<string, unknown>>,
    activities: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
    locks: 0,
  };
  let createdFollowUpId = 0;
  const tx = {
    user: {
      findFirst: async () => ({ role: "COUNSELLOR" }),
    },
    $queryRaw: async () => {
      calls.locks += 1;
      return [];
    },
    lead: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        calls.leadReads.push(where);
        return options.leadVisible === false || where.organizationId !== lead.organizationId
          ? null
          : lead;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(lead, data);
        return lead;
      },
    },
    leadNote: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: data.id,
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
        author: { id: "user-a", name: "Alex", email: "alex@example.test" },
      }),
    },
    leadFollowUp: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created = makeFollowUp(
          `follow-up-new-${++createdFollowUpId}`,
          data.scheduledAt as Date,
          data,
        );
        followUps.push(created);
        return {
          ...created,
          lead: { ...lead },
          employee: { id: "user-a", name: "Alex", email: "alex@example.test" },
          createdBy: { id: "user-a", name: "Alex", email: "alex@example.test" },
        };
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        calls.followUpWhere.push(where);
        if (typeof where.id === "string") {
          const found = followUps.find(
            (item) =>
              item.id === where.id &&
              item.leadId === where.leadId &&
              item.organizationId === where.organizationId,
          );
          return found ? { ...found } : null;
        }
        const pending = followUps
          .filter(
            (item) =>
              item.leadId === where.leadId &&
              item.organizationId === where.organizationId &&
              item.status === where.status,
          )
          .sort((left, right) => left.scheduledAt.getTime() - right.scheduledAt.getTime());
        return pending[0] ? { ...pending[0] } : null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        const item = followUps.find(({ id }) => id === where.id)!;
        Object.assign(item, data);
        return {
          ...item,
          lead: { ...lead },
          employee: { id: "user-a", name: "Alex", email: "alex@example.test" },
          createdBy: { id: "user-a", name: "Alex", email: "alex@example.test" },
        };
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        calls.followUpWhere.push(where);
        if (where.type === "CALL" && where.status === "PENDING")
          return followUps
            .filter((item) => item.type === "CALL" && item.status === "PENDING")
            .sort((left, right) => left.scheduledAt.getTime() - right.scheduledAt.getTime())
            .map((item) => ({ ...item }));
        return [];
      },
      updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: Record<string, unknown> }) => {
        let count = 0;
        for (const item of followUps) {
          if (where.id.in.includes(item.id)) {
            Object.assign(item, data);
            count += 1;
          }
        }
        return { count };
      },
      count: async () => 0,
    },
    leadActivity: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        calls.activities.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        calls.audits.push(data);
        return data;
      },
    },
    teamMember: {
      findMany: async ({ where }: { where: Record<string, unknown> }) =>
        where.userId === "user-a"
          ? [{ teamId: "team-a" }]
          : [{ userId: "user-a" }, { userId: "user-b" }],
    },
  };
  return { tx: tx as never, lead, followUps, calls };
};

test("note validation trims content and enforces the 2000 character limit", () => {
  assert.equal(createLeadNoteSchema.parse({ content: "  callback  " }).content, "callback");
  assert.equal(createLeadNoteSchema.safeParse({ content: "  " }).success, false);
  assert.equal(createLeadNoteSchema.safeParse({ content: "x".repeat(2001) }).success, false);
});

test("follow-up creation accepts optional call outcomes and completion requires outcome", () => {
  const future = new Date(Date.now() + 60_000);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "CALL", scheduledAt: future }).success, true);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "CALL", callOutcome: "CALL_PICKUP", scheduledAt: future }).success, true);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "CALL", callOutcome: "NUMBER_DOES_NOT_EXIST", scheduledAt: future }).success, true);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "CALL", callOutcome: "LEAD_DECLINE", scheduledAt: future }).success, true);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "CALL", callOutcome: "OTHER", outcomeReason: "Other result", scheduledAt: future }).success, true);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "WHATSAPP", callOutcome: "CALL_PICKUP", scheduledAt: future }).success, false);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "CALL", callOutcome: "NOT_ANSWERING", notes: "Not pickup", scheduledAt: future }).success, false);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "WHATSAPP", scheduledAt: future }).success, true);
  assert.equal(createLeadFollowUpSchema.safeParse({ type: "MEETING", scheduledAt: future }).success, true);
  assert.equal(completeLeadFollowUpSchema.safeParse({}).success, false);
  assert.equal(completeLeadFollowUpSchema.safeParse({ callOutcome: "OTHER" }).success, false);
  assert.equal(completeLeadFollowUpSchema.safeParse({ callOutcome: "OTHER", outcomeReason: "Other reason" }).success, true);
});

test("merged follow-up action schema rejects fields from other actions and invalid next schedules", () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  assert.equal(leadFollowUpActionSchema.safeParse({ action: "COMPLETE", callOutcome: "CALL_PICKUP", nextScheduledAt: future }).success, true);
  assert.equal(leadFollowUpActionSchema.safeParse({ action: "RESCHEDULE", scheduledAt: future, callOutcome: "CALL_PICKUP" }).success, false);
  assert.equal(leadFollowUpActionSchema.safeParse({ action: "CANCEL", scheduledAt: future }).success, false);
  assert.equal(leadFollowUpActionSchema.safeParse({ action: "COMPLETE", callOutcome: "LEAD_DECLINE", nextScheduledAt: future }).success, false);
  assert.equal(leadFollowUpActionSchema.safeParse({ action: "COMPLETE", callOutcome: "OTHER" }).success, false);
});

test("lead detail call results record all outcomes and leave one pending call for Internal and SaaS", async () => {
  const outcomes = [
    "CALL_PICKUP",
    "SWITCH_OFF",
    "NOT_REACHABLE",
    "NOT_ANSWERING",
    "NUMBER_DOES_NOT_EXIST",
    "INCOMING_NOT_AVAILABLE",
    "LEAD_DECLINE",
    "OTHER",
  ] as const;
  for (const workspaceType of ["INTERNAL", "SAAS"] as const) {
    for (const [index, callOutcome] of outcomes.entries()) {
      const pending = index % 2 === 0
        ? [
            makeFollowUp("pending-call-a", new Date(Date.now() + 60_000)),
            makeFollowUp("pending-call-b", new Date(Date.now() + 120_000)),
          ]
        : [];
      const hadPendingCalls = pending.length > 0;
      const { tx, followUps, lead } = makeTx({ followUps: pending });
      const nextAt = new Date(Date.now() + 86_400_000);
      const result = await scheduleLeadFollowUpInTransaction(
        tx,
        { ...actor(), workspaceType },
        "lead-a",
        createLeadFollowUpSchema.parse({
          type: "CALL",
          callOutcome,
          ...(callOutcome === "OTHER" ? { outcomeReason: "Other result" } : {}),
          ...(callOutcome === "CALL_PICKUP" ? { notes: "Pickup notes" } : {}),
          scheduledAt: nextAt,
        }),
      );
      assert.equal(result.callOutcome, callOutcome);
      assert.equal(lead.lifecycleStatus, callOutcome === "LEAD_DECLINE" ? "LOST" : callOutcome === "NUMBER_DOES_NOT_EXIST" ? "INVALID" : "FOLLOW_UP");
      assert.equal(followUps.filter((item) => item.type === "CALL" && item.status === "PENDING").length, 1);
      assert.equal(followUps.find((item) => item.status === "COMPLETED")?.callOutcome, callOutcome);
      if (hadPendingCalls) assert.equal(followUps.find((item) => item.id === "pending-call-b")?.status, "CANCELLED");
      assert.equal(followUps.find((item) => item.status === "PENDING")?.scheduledAt.getTime(), nextAt.getTime());
    }
  }
});

test("assigned leads receive one CALL follow-up; reassignment moves its employee", async () => {
  const created = makeTx({ lead: { ...makeLead(), assignedToId: "user-a" } });
  const createdItem = await createAssignedLeadFollowUpInTransaction(created.tx, actor(), created.lead);
  assert.equal(created.followUps.length, 1);
  assert.equal(created.followUps[0]?.type, "CALL");
  assert.equal(created.followUps[0]?.status, "PENDING");
  assert.equal(created.followUps[0]?.employeeId, "user-a");
  assert.ok(created.followUps[0]!.scheduledAt.getTime() > Date.now());
  assert.equal(createdItem?.type, "CALL");
  assert.equal(created.calls.activities.at(-1)?.type, "FOLLOW_UP_SET");

  const existing = makeTx({
    lead: { ...makeLead(), assignedToId: "user-b" },
    followUps: [makeFollowUp("fu-existing", new Date(Date.now() + 60_000))],
  });
  await createAssignedLeadFollowUpInTransaction(existing.tx, actor(), existing.lead);
  assert.equal(existing.followUps.length, 1);
  assert.equal(existing.followUps[0]?.employeeId, "user-b");
});

test("adding a note records the session author, NOTE_ADDED activity, and audit", async () => {
  const { tx, calls } = makeTx();
  const note = await addLeadNoteInTransaction(
    tx,
    actor(),
    "lead-a",
    createLeadNoteSchema.parse({ content: "  Called back  " }),
  );
  assert.equal(note.content, "Called back");
  assert.equal(note.authorId, "user-a");
  assert.equal(calls.activities[0]?.type, "NOTE_ADDED");
  assert.equal(calls.audits[0]?.action, "lead.note_added");
});

test("a lead outside the organization returns the same lead 404", async () => {
  const { tx, calls } = makeTx({ leadVisible: false });
  await assert.rejects(
    addLeadNoteInTransaction(
      tx,
      actor(),
      "lead-from-org-b",
      createLeadNoteSchema.parse({ content: "A note" }),
    ),
    (error: unknown) => {
      assert.ok(error instanceof LeadApiError);
      assert.equal(error.status, 404);
      assert.equal(error.code, "LEAD_NOT_FOUND");
      assert.equal(error.message, "Lead not found");
      return true;
    },
  );
  assert.equal(calls.leadReads[0]?.organizationId, "org-a");
});

test("lead scope helper retains SELF, TEAM, ALL, and NONE behavior", async () => {
  const self = await leadScopeWhere(makeTx().tx, actor("SELF"));
  assert.deepEqual(self, {
    OR: [{ ownerId: { in: ["user-a"] } }, { assignedToId: { in: ["user-a"] } }],
  });
  const team = await leadScopeWhere(makeTx().tx, actor("TEAM"));
  assert.deepEqual(team, {
    OR: [
      { ownerId: { in: ["user-a", "user-b"] } },
      { assignedToId: { in: ["user-a", "user-b"] } },
    ],
  });
  assert.deepEqual(await leadScopeWhere(makeTx().tx, actor("ALL")), {});
  await assert.rejects(leadScopeWhere(makeTx().tx, actor("NONE")), {
    code: "FORBIDDEN",
  });
});

test("scheduling updates nextFollowUpAt to the earliest pending date without changing lead status", async () => {
  const { tx, lead, followUps, calls } = makeTx({
    followUps: [
      makeFollowUp("follow-up-later", new Date(Date.now() + 5 * 86_400_000)),
    ],
  });
  const scheduledAt = new Date(Date.now() + 2 * 86_400_000);
  const result = await scheduleLeadFollowUpInTransaction(
    tx,
    actor(),
    "lead-a",
    createLeadFollowUpSchema.parse({ type: "CALL", scheduledAt }),
  );
  assert.equal(followUps.length, 2);
  assert.equal(followUps[1]?.employeeId, "user-a");
  assert.equal(lead.nextFollowUpAt?.toISOString(), scheduledAt.toISOString());
  assert.equal(lead.lifecycleStatus, "NEW");
  assert.equal(result.nextFollowUpAt?.toISOString(), scheduledAt.toISOString());
  assert.equal(calls.activities[0]?.type, "FOLLOW_UP_SET");
  assert.equal(calls.audits[0]?.action, "lead.follow_up_scheduled");
});

test("closed leads reject scheduling with the stable code and message", async () => {
  const { tx, calls } = makeTx({ lead: makeLead("CONVERTED") });
  await assert.rejects(
    scheduleLeadFollowUpInTransaction(
      tx,
      actor(),
      "lead-a",
    createLeadFollowUpSchema.parse({ type: "CALL",
        scheduledAt: new Date(Date.now() + 86_400_000),
      }),
    ),
    (error: unknown) => {
      assert.ok(error instanceof LeadApiError);
      assert.equal(error.status, 409);
      assert.equal(error.code, "LEAD_CLOSED");
      assert.equal(error.message, "Cannot schedule a follow-up for a closed lead");
      return true;
    },
  );
  assert.equal(calls.activities.length, 0);
  assert.equal(calls.audits.length, 0);
});

test("an unassigned lead cannot receive a follow-up", async () => {
  const lead = { ...makeLead(), assignedToId: null };
  const { tx } = makeTx({ lead });
  await assert.rejects(
    scheduleLeadFollowUpInTransaction(tx, actor(), "lead-a", createLeadFollowUpSchema.parse({ type: "CALL", scheduledAt: new Date(Date.now() + 86_400_000) })),
    (error: unknown) => error instanceof LeadApiError && error.status === 409 && error.code === "LEAD_NOT_ASSIGNED",
  );
});

test("past follow-up dates are rejected with INVALID_FOLLOW_UP_DATE", async () => {
  const { tx, followUps, calls } = makeTx();
  await assert.rejects(
    scheduleLeadFollowUpInTransaction(
      tx,
      actor(),
      "lead-a",
      createLeadFollowUpSchema.parse({ type: "CALL",
        scheduledAt: new Date(Date.now() - 60_000),
      }),
    ),
    (error: unknown) => {
      assert.ok(error instanceof LeadApiError);
      assert.equal(error.status, 400);
      assert.equal(error.code, "INVALID_FOLLOW_UP_DATE");
      assert.equal(error.message, "Follow-up date must be in the future");
      return true;
    },
  );
  assert.equal(followUps.length, 0);
  assert.equal(calls.activities.length, 0);
  assert.equal(calls.audits.length, 0);
});

test("completing a follow-up recalculates nextFollowUpAt from remaining pending items", async () => {
  const earliest = new Date(Date.now() + 3 * 86_400_000);
  const later = new Date(Date.now() + 7 * 86_400_000);
  const { tx, lead, followUps, calls } = makeTx({
    followUps: [
      makeFollowUp("follow-up-complete", new Date(Date.now() + 86_400_000)),
      makeFollowUp("follow-up-earliest", earliest),
      makeFollowUp("follow-up-later", later),
    ],
  });
  lead.nextFollowUpAt = new Date(Date.now() + 86_400_000);
  const result = await completeLeadFollowUpInTransaction(
    tx,
    actor(),
    "lead-a",
    "follow-up-complete",
    completeLeadFollowUpSchema.parse({ callOutcome: "CALL_PICKUP", notes: "  Call completed  " }),
  );
  assert.equal(followUps[0]?.status, "COMPLETED");
  assert.equal(followUps[0]?.notes, "Call completed");
  assert.ok(followUps[0]?.completedAt instanceof Date);
  assert.equal(lead.nextFollowUpAt?.toISOString(), earliest.toISOString());
  assert.equal(lead.lifecycleStatus, "FOLLOW_UP");
  assert.equal(result.lead.status, "FOLLOW_UP");
  assert.equal(result.nextFollowUpAt?.toISOString(), earliest.toISOString());
  assert.equal(calls.activities[0]?.type, "FOLLOW_UP_SET");
  assert.deepEqual(calls.activities[0]?.metadata, {
    action: "FOLLOW_UP_COMPLETED",
    followUpId: "follow-up-complete",
    type: "CALL",
    callOutcome: "CALL_PICKUP",
    outcomeReason: null,
    notes: "Call completed",
  });
  assert.equal(calls.audits[0]?.action, "lead.follow_up_completed");
});

test("completion creates explicit and default retry follow-ups only for permitted outcomes", async () => {
  const explicitAt = new Date(Date.now() + 2 * 86_400_000);
  const explicit = makeTx({ followUps: [makeFollowUp("fu-explicit", new Date(Date.now() + 60_000))] });
  await completeLeadFollowUpInTransaction(
    explicit.tx,
    actor(),
    "lead-a",
    "fu-explicit",
    { ...completeLeadFollowUpSchema.parse({ callOutcome: "CALL_PICKUP" }), nextScheduledAt: explicitAt },
  );
  assert.equal(explicit.followUps.length, 2);
  assert.equal(explicit.followUps[1]?.status, "PENDING");
  assert.equal(explicit.followUps[1]?.scheduledAt.toISOString(), explicitAt.toISOString());

  const retry = makeTx({ followUps: [makeFollowUp("fu-retry", new Date(Date.now() + 60_000))] });
  await completeLeadFollowUpInTransaction(
    retry.tx,
    actor(),
    "lead-a",
    "fu-retry",
    completeLeadFollowUpSchema.parse({ callOutcome: "NOT_ANSWERING" }),
  );
  assert.equal(retry.followUps.length, 2);
  assert.equal(retry.followUps[1]?.status, "PENDING");
  assert.ok(retry.followUps[1]!.scheduledAt.getTime() > Date.now());

  const noRetry = makeTx({ followUps: [makeFollowUp("fu-no-retry", new Date(Date.now() + 60_000))] });
  await completeLeadFollowUpInTransaction(
    noRetry.tx,
    actor(),
    "lead-a",
    "fu-no-retry",
    completeLeadFollowUpSchema.parse({ callOutcome: "CALL_PICKUP" }),
  );
  assert.equal(noRetry.followUps.length, 1);
});

test("the lead's response decides the status, and unanswered calls keep it", async () => {
  const later = new Date(Date.now() + 2 * 86_400_000);
  const complete = async (status: string, body: Record<string, unknown>) => {
    const { tx, lead, followUps } = makeTx({
      lead: makeLead(status),
      followUps: [makeFollowUp("follow-up-a", new Date(Date.now() + 60_000))],
    });
    const parsed = leadFollowUpActionSchema.parse({ action: "COMPLETE", ...body });
    assert.equal(parsed.action, "COMPLETE");
    if (parsed.action === "COMPLETE")
      await completeLeadFollowUpInTransaction(tx, actor(), "lead-a", "follow-up-a", parsed);
    return { lead: lead as Record<string, unknown>, followUp: followUps[0] as Record<string, unknown> };
  };
  const cases = [
    [{ leadResponse: "INTERESTED" }, "QUALIFIED"],
    [{ leadResponse: "NOT_SURE" }, "NOT_SURE"],
    [{ leadResponse: "NOT_INTERESTED", lostReason: "Joined elsewhere" }, "LOST"],
    [{ leadResponse: "CALL_LATER", nextScheduledAt: later }, "FOLLOW_UP"],
  ] as const;
  for (const [body, status] of cases) {
    const { lead, followUp } = await complete("NEW", { callOutcome: "CALL_PICKUP", ...body });
    assert.equal(lead.lifecycleStatus, status);
    assert.equal(followUp.leadResponse, body.leadResponse);
    assert.equal(lead.lostReason, status === "LOST" ? "Joined elsewhere" : null);
  }
  for (const status of ["QUALIFIED", "NOT_SURE"])
    assert.equal((await complete(status, { callOutcome: "NOT_ANSWERING" })).lead.lifecycleStatus, status);
});

test("the lead's response is validated", () => {
  const valid = (body: Record<string, unknown>) =>
    leadFollowUpActionSchema.safeParse({ action: "COMPLETE", callOutcome: "CALL_PICKUP", ...body }).success;
  assert.equal(valid({ leadResponse: "INTERESTED" }), true);
  assert.equal(valid({ leadResponse: "NOT_INTERESTED" }), false);
  assert.equal(valid({ leadResponse: "CALL_LATER" }), false);
  assert.equal(valid({ leadResponse: "INTERESTED", lostReason: "No" }), false);
  assert.equal(valid({ callOutcome: "SWITCH_OFF", leadResponse: "INTERESTED" }), false);
});

test("completion maps all call outcomes to the requested lead status", async () => {
  const cases = [
    ["CALL_PICKUP", "FOLLOW_UP"],
    ["SWITCH_OFF", "FOLLOW_UP"],
    ["NOT_REACHABLE", "FOLLOW_UP"],
    ["NOT_ANSWERING", "FOLLOW_UP"],
    ["INCOMING_NOT_AVAILABLE", "FOLLOW_UP"],
    ["OTHER", "FOLLOW_UP"],
    ["NUMBER_DOES_NOT_EXIST", "INVALID"],
    ["LEAD_DECLINE", "LOST"],
  ] as const;
  for (const [callOutcome, expectedStatus] of cases) {
    const { tx, lead } = makeTx({
      followUps: [makeFollowUp("follow-up-new", new Date(Date.now() + 60_000))],
    });
    const result = await completeLeadFollowUpInTransaction(
      tx,
      actor(),
      "lead-a",
      "follow-up-new",
      completeLeadFollowUpSchema.parse({
        callOutcome,
        ...(callOutcome === "OTHER" ? { outcomeReason: "Other outcome" } : {}),
      }),
    );
    assert.equal(lead.lifecycleStatus, expectedStatus);
    assert.equal(result.lead.status, expectedStatus);
    assert.equal(result.status, "COMPLETED");
  }
});

test("PENDING and MISSED follow-ups can be cancelled without changing lead status", async () => {
  for (const initialStatus of ["PENDING", "MISSED"] as const) {
    const { tx, lead, followUps, calls } = makeTx({
      followUps: [makeFollowUp("fu-cancel", new Date(Date.now() - 60_000), { status: initialStatus, notes: "Original note" })],
    });
    const result = await cancelLeadFollowUpInTransaction(
      tx, actor(), "lead-a", "fu-cancel",
      cancelLeadFollowUpSchema.parse({ notes: "Customer asked to cancel" }),
    );
    assert.equal(followUps[0]?.status, "CANCELLED");
    assert.equal(followUps[0]?.completedAt, null);
    assert.equal(followUps[0]?.notes, "Original note");
    assert.equal(lead.lifecycleStatus, "NEW");
    assert.equal(result.status, "CANCELLED");
    assert.equal(result.nextFollowUpAt, null);
    assert.equal(calls.activities[0]?.type, "FOLLOW_UP_SET");
    assert.equal((calls.activities[0]?.metadata as { notes?: string }).notes, "Customer asked to cancel");
    assert.equal(calls.audits[0]?.action, "lead.follow_up_cancelled");
  }
});

test("cancelling recalculates nextFollowUpAt from remaining pending follow-ups", async () => {
  const nextAt = new Date(Date.now() + 2 * 86_400_000);
  const { tx, lead } = makeTx({ followUps: [
    makeFollowUp("fu-cancel", new Date(Date.now() + 86_400_000)),
    makeFollowUp("fu-next", nextAt),
  ] });
  const result = await cancelLeadFollowUpInTransaction(tx, actor(), "lead-a", "fu-cancel", cancelLeadFollowUpSchema.parse({}));
  assert.equal(lead.nextFollowUpAt?.toISOString(), nextAt.toISOString());
  assert.equal(result.nextFollowUpAt?.toISOString(), nextAt.toISOString());
});

test("PENDING and MISSED follow-ups can be rescheduled; MISSED returns to PENDING", async () => {
  for (const initialStatus of ["PENDING", "MISSED"] as const) {
    const { tx, lead, followUps, calls } = makeTx({
      followUps: [makeFollowUp("fu-reschedule", new Date(Date.now() - 60_000), { status: initialStatus })],
    });
    const previousScheduledAt = followUps[0]!.scheduledAt.toISOString();
    const scheduledAt = new Date(Date.now() + 86_400_000);
    const result = await rescheduleLeadFollowUpInTransaction(
      tx, actor(), "lead-a", "fu-reschedule",
      rescheduleLeadFollowUpSchema.parse({ scheduledAt }),
    );
    assert.equal(followUps[0]?.status, "PENDING");
    assert.equal(followUps[0]?.scheduledAt.toISOString(), scheduledAt.toISOString());
    assert.equal(result.isOverdue, false);
    assert.equal(result.nextFollowUpAt?.toISOString(), scheduledAt.toISOString());
    assert.equal(lead.lifecycleStatus, "NEW");
    assert.equal(calls.audits[0]?.action, "lead.follow_up_rescheduled");
    assert.deepEqual(calls.activities[0]?.metadata, {
      action: "FOLLOW_UP_RESCHEDULED",
      followUpId: "fu-reschedule",
      previousScheduledAt,
      scheduledAt: scheduledAt.toISOString(),
      notes: null,
    });
  }
});

test("completed/cancelled follow-ups and past reschedule dates are rejected", async () => {
  for (const status of ["COMPLETED", "CANCELLED"] as const) {
    const { tx } = makeTx({
      followUps: [makeFollowUp("fu-closed", new Date(), { status, completedAt: status === "COMPLETED" ? new Date() : null })],
    });
    await assert.rejects(
      cancelLeadFollowUpInTransaction(tx, actor(), "lead-a", "fu-closed", cancelLeadFollowUpSchema.parse({})),
      (error: unknown) => error instanceof LeadApiError && error.status === 400,
    );
    await assert.rejects(
      rescheduleLeadFollowUpInTransaction(tx, actor(), "lead-a", "fu-closed", rescheduleLeadFollowUpSchema.parse({ scheduledAt: new Date(Date.now() + 60_000) })),
      (error: unknown) => error instanceof LeadApiError && error.status === 400,
    );
  }
  const { tx } = makeTx({ followUps: [makeFollowUp("fu-past", new Date(), { status: "MISSED" })] });
  await assert.rejects(
    rescheduleLeadFollowUpInTransaction(tx, actor(), "lead-a", "fu-past", rescheduleLeadFollowUpSchema.parse({ scheduledAt: new Date(Date.now() - 60_000) })),
    (error: unknown) => error instanceof LeadApiError && error.status === 400 && error.code === "INVALID_FOLLOW_UP_DATE",
  );
});

test("cancel and reschedule preserve tenant and record-scope 404 behavior", async () => {
  const unrelated = makeTx({ followUps: [makeFollowUp("fu-other", new Date(), { leadId: "lead-other" })] });
  await assert.rejects(cancelLeadFollowUpInTransaction(unrelated.tx, actor(), "lead-a", "fu-other", cancelLeadFollowUpSchema.parse({})), (e: unknown) => e instanceof LeadApiError && e.status === 404);
  await assert.rejects(rescheduleLeadFollowUpInTransaction(unrelated.tx, actor(), "lead-a", "fu-other", rescheduleLeadFollowUpSchema.parse({ scheduledAt: new Date(Date.now() + 60_000) })), (e: unknown) => e instanceof LeadApiError && e.status === 404);
  const hidden = makeTx({ leadVisible: false, followUps: [makeFollowUp("fu-hidden", new Date())] });
  await assert.rejects(cancelLeadFollowUpInTransaction(hidden.tx, actor(), "lead-a", "fu-hidden", cancelLeadFollowUpSchema.parse({})), (e: unknown) => e instanceof LeadApiError && e.status === 404);
  await assert.rejects(rescheduleLeadFollowUpInTransaction(hidden.tx, actor(), "lead-a", "fu-hidden", rescheduleLeadFollowUpSchema.parse({ scheduledAt: new Date(Date.now() + 60_000) })), (e: unknown) => e instanceof LeadApiError && e.status === 404);
});

test("already-completed and unrelated follow-up IDs return stable errors", async () => {
  const done = makeFollowUp("follow-up-done", new Date(), {
    status: "COMPLETED",
    completedAt: new Date(),
  });
  const completedTx = makeTx({ followUps: [done] });
  await assert.rejects(
    completeLeadFollowUpInTransaction(
      completedTx.tx,
      actor(),
      "lead-a",
      done.id,
      completeLeadFollowUpSchema.parse({ callOutcome: "CALL_PICKUP" }),
    ),
    (error: unknown) => {
      assert.ok(error instanceof LeadApiError);
      assert.equal(error.status, 400);
      assert.equal(error.code, "FOLLOW_UP_ALREADY_COMPLETED");
      assert.equal(error.message, "Follow-up is already completed");
      return true;
    },
  );

  const unrelatedTx = makeTx({
    followUps: [makeFollowUp("follow-up-other-lead", new Date(), { leadId: "lead-other" })],
  });
  await assert.rejects(
    completeLeadFollowUpInTransaction(
      unrelatedTx.tx,
      actor(),
      "lead-a",
      "follow-up-other-lead",
      completeLeadFollowUpSchema.parse({ callOutcome: "CALL_PICKUP" }),
    ),
    (error: unknown) => {
      assert.ok(error instanceof LeadApiError);
      assert.equal(error.status, 404);
      assert.equal(error.code, "FOLLOW_UP_NOT_FOUND");
      assert.equal(error.message, "Follow-up not found");
      return true;
    },
  );
  assert.equal(unrelatedTx.calls.followUpWhere[0]?.organizationId, "org-a");
  assert.equal(unrelatedTx.calls.followUpWhere[0]?.leadId, "lead-a");
});

test("follow-up list remains tenant and lead-scope constrained", async () => {
  const { tx, calls } = makeTx();
  await listLeadFollowUpsInTransaction(
    tx,
    actor("SELF"),
    listLeadFollowUpsQuerySchema.parse({ bucket: "today", employeeId: "user-a", leadId: "lead-a", type: "CALL", callOutcome: "CALL_PICKUP", status: "PENDING", from: new Date(), to: new Date(Date.now() + 60_000) }),
  );
  const where = calls.followUpWhere.at(-1)!;
  const clauses = where.AND as Array<Record<string, unknown>>;
  assert.deepEqual(clauses[0], { organizationId: "org-a" });
  assert.ok(clauses.some((clause) => clause.leadId === "lead-a"));
  assert.ok(clauses.some((clause) => clause.type === "CALL"));
  assert.ok(clauses.some((clause) => clause.callOutcome === "CALL_PICKUP"));
  assert.deepEqual(clauses[1], {
    lead: {
      is: {
        organizationId: "org-a",
        deletedAt: null,
        AND: [
          {
            OR: [
              { ownerId: { in: ["user-a"] } },
              { assignedToId: { in: ["user-a"] } },
            ],
          },
        ],
      },
    },
  });
});

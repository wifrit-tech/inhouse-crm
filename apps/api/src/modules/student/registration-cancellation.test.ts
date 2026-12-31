import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "../../generated/prisma/client.js";
import {
  cancelStudentRegistrationInTransaction,
  restoreStudentRegistrationInTransaction,
} from "./registration-cancellation.js";

const actor = {
  organizationId: "org-a",
  userId: "admin-a",
  role: "CRM_ORGANIZATION_ADMIN",
};
const makeTransaction = (
  options: {
    organizationId?: string;
    assignedToId?: string;
    userId?: string | null;
    userRole?: string;
    userStatus?: string;
    paid?: boolean;
    consultancyPaid?: boolean;
    openPaymentLink?: boolean;
    openAttempt?: boolean;
    chequePending?: boolean;
  } = {},
) => {
  const state = {
    student: {
      id: "student-a",
      organizationId: options.organizationId ?? "org-a",
      userId: options.userId === undefined ? "student-user-a" : options.userId,
      cancelledAt: null as Date | null,
      cancelledById: null as string | null,
      cancelReason: null as string | null,
    },
    user: {
      id: "student-user-a",
      organizationId: "org-a",
      role: options.userRole ?? "STUDENT",
      status: options.userStatus ?? "ACTIVE",
    },
    payments: options.paid
      ? [{ amount: new Prisma.Decimal(9000), amountPaid: new Prisma.Decimal(10000) }]
      : [],
    audits: [] as Array<{ data: Record<string, unknown> }>,
  };
  const tx = {
    $executeRaw: async () => 1,
    consultancyAccount: {
      findFirst: async () =>
        options.consultancyPaid
          ? { totalFee: new Prisma.Decimal(90000), paidTotal: new Prisma.Decimal(5000), concessionTotal: new Prisma.Decimal(0) }
          : null,
    },
    consultancyEntry: { aggregate: async () => ({ _sum: { amount: options.chequePending ? new Prisma.Decimal(4000) : null } }) },
    paymentLink: { findFirst: async () => (options.openPaymentLink ? { id: "link-a" } : null) },
    studentRefund: { findMany: async () => [] },
    paymentAttempt: { findFirst: async () => (options.openAttempt ? { id: "attempt-a" } : null) },
    student: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        if (
          where.id !== state.student.id ||
          where.organizationId !== state.student.organizationId
        )
          return null;
        const lead = where.lead as { assignedToId?: string } | undefined;
        if (lead && lead.assignedToId !== options.assignedToId) return null;
        return { ...state.student };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        if (
          where.id !== state.student.id ||
          where.organizationId !== state.student.organizationId
        )
          return { count: 0 };
        if (
          (where.cancelledAt === null && state.student.cancelledAt !== null) ||
          (where.cancelledAt instanceof Date &&
            state.student.cancelledAt?.getTime() !==
              where.cancelledAt.getTime())
        )
          return { count: 0 };
        Object.assign(state.student, data);
        return { count: 1 };
      },
    },
    payment: {
      findMany: async () => state.payments,
    },
    user: {
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        if (
          where.id !== state.user.id ||
          where.organizationId !== state.user.organizationId ||
          where.role !== state.user.role ||
          where.status !== state.user.status
        )
          return { count: 0 };
        Object.assign(state.user, data);
        return { count: 1 };
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.audits.push({ data });
        return data;
      },
      findFirst: async ({
        where,
      }: {
        where: { metadata: { path: string[]; equals: string } };
      }) => {
        const entry = state.audits.find(({ data }) => {
          const metadata = data.metadata as Record<string, unknown>;
          return metadata.cancelledAt === where.metadata.equals;
        });
        return entry ? { metadata: entry.data.metadata } : null;
      },
    },
  };
  return { tx: tx as never, state };
};

test("cancellation is tenant-scoped and denies cross-organization students", async () => {
  const { tx } = makeTransaction();
  await assert.rejects(
    cancelStudentRegistrationInTransaction(
      tx,
      { ...actor, organizationId: "org-b" },
      "student-a",
      "Duplicate registration",
    ),
    (error: { status?: number }) => error.status === 404,
  );
});

test("an active payment link blocks cancellation so the student cannot pay for a cancelled registration", async () => {
  const { tx, state } = makeTransaction({ openPaymentLink: true });
  await assert.rejects(
    cancelStudentRegistrationInTransaction(tx, actor, "student-a", "Duplicate registration"),
    (error: { status?: number; reason?: string }) => error.status === 409 && error.reason === "PAYMENT_LINK_ACTIVE",
  );
  assert.equal(state.student.cancelledAt, null);
});

test("a pending consultancy cheque blocks cancellation until the bank has answered", async () => {
  const { tx, state } = makeTransaction({ chequePending: true });
  await assert.rejects(
    cancelStudentRegistrationInTransaction(tx, actor, "student-a", "Duplicate registration"),
    (error: { status?: number; reason?: string }) => error.status === 409 && error.reason === "CHEQUE_PENDING",
  );
  assert.equal(state.student.cancelledAt, null);
});

test("a payment in progress blocks cancellation until it is finished", async () => {
  const { tx, state } = makeTransaction({ openAttempt: true });
  await assert.rejects(
    cancelStudentRegistrationInTransaction(tx, actor, "student-a", "Duplicate registration"),
    (error: { status?: number; reason?: string }) => error.status === 409 && error.reason === "PAYMENT_IN_PROGRESS",
  );
  assert.equal(state.student.cancelledAt, null);
});

test("only organization admins and counsellors can cancel; counsellors must be assigned", async () => {
  const { tx: adminTx } = makeTransaction();
  await assert.rejects(
    cancelStudentRegistrationInTransaction(
      adminTx,
      { ...actor, role: "SALES_MANAGER" },
      "student-a",
      "Duplicate registration",
    ),
    (error: { status?: number }) => error.status === 403,
  );
  const { tx } = makeTransaction({ assignedToId: "counsellor-b" });
  await assert.rejects(
    cancelStudentRegistrationInTransaction(
      tx,
      { organizationId: "org-a", userId: "counsellor-a", role: "COUNSELLOR" },
      "student-a",
      "Duplicate registration",
    ),
    (error: { status?: number }) => error.status === 404,
  );
  const assigned = makeTransaction({ assignedToId: "counsellor-a" });
  const result = await cancelStudentRegistrationInTransaction(
    assigned.tx,
    { organizationId: "org-a", userId: "counsellor-a", role: "COUNSELLOR" },
    "student-a",
    "Duplicate registration",
  );
  assert.equal(result.status, "Cancelled");
});

test("conditional cancellation permits only one simultaneous cancellation", async () => {
  const { tx, state } = makeTransaction();
  const results = await Promise.allSettled([
    cancelStudentRegistrationInTransaction(
      tx,
      actor,
      "student-a",
      "Duplicate registration",
    ),
    cancelStudentRegistrationInTransaction(
      tx,
      actor,
      "student-a",
      "Incorrect record",
    ),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  assert.equal(
    results.filter((result) => result.status === "rejected").length,
    1,
  );
  assert.ok(state.student.cancelledAt);
  assert.equal(
    state.audits.filter(
      ({ data }) => data.action === "student.registration_cancelled",
    ).length,
    1,
  );
});

test("a counsellor cannot cancel a student who has paid, and nothing changes", async () => {
  const counsellor = { organizationId: "org-a", userId: "counsellor-a", role: "COUNSELLOR" };
  for (const [options, reason] of [
    [{ paid: true }, "VERIFIED_REGISTRATION_PAYMENT"],
    [{ consultancyPaid: true }, "CONSULTANCY_FEE_PAID"],
  ] as const) {
    const { tx, state } = makeTransaction({ ...options, assignedToId: "counsellor-a" });
    await assert.rejects(
      cancelStudentRegistrationInTransaction(tx, counsellor, "student-a", "Duplicate registration", true),
      (error: { status?: number; reason?: string }) => error.status === 409 && error.reason === reason,
    );
    assert.equal(state.student.cancelledAt, null);
    assert.equal(state.user.status, "ACTIVE");
  }
});

test("the organization admin cancels a paid student only after confirming, and the amounts are recorded", async () => {
  const { tx, state } = makeTransaction({ paid: true, consultancyPaid: true });
  await assert.rejects(
    cancelStudentRegistrationInTransaction(tx, actor, "student-a", "Duplicate registration"),
    (error: { status?: number; reason?: string; message?: string }) =>
      error.status === 409 && error.reason === "CONFIRM_PAID_CANCELLATION" && error.message!.includes("₹15,000"),
  );
  assert.equal(state.student.cancelledAt, null);
  assert.equal(state.user.status, "ACTIVE");
  await cancelStudentRegistrationInTransaction(tx, actor, "student-a", "Duplicate registration", true);
  assert.ok(state.student.cancelledAt);
  const { paid, concession, dues } = state.audits[0]!.data.metadata as Record<string, unknown>;
  assert.deepEqual([paid, concession, dues], ["15000.00", "0.00", "75000.00"]);
});

test("cancellation handles missing accounts and never disables a linked staff account", async () => {
  const noAccount = makeTransaction({ userId: null });
  await cancelStudentRegistrationInTransaction(
    noAccount.tx,
    actor,
    "student-a",
    "Duplicate registration",
  );
  assert.equal(noAccount.state.user.status, "ACTIVE");
  assert.equal(
    (noAccount.state.audits[0]?.data.metadata as Record<string, unknown>)
      .accountDisabledByCancellation,
    false,
  );

  const staffAccount = makeTransaction({ userRole: "COUNSELLOR" });
  await cancelStudentRegistrationInTransaction(
    staffAccount.tx,
    actor,
    "student-a",
    "Duplicate registration",
  );
  assert.equal(staffAccount.state.user.status, "ACTIVE");
  assert.equal(
    (staffAccount.state.audits[0]?.data.metadata as Record<string, unknown>)
      .accountDisabledByCancellation,
    false,
  );
});

test("organization admin can restore and only re-enables the account disabled by cancellation", async () => {
  const { tx, state } = makeTransaction();
  await cancelStudentRegistrationInTransaction(
    tx,
    actor,
    "student-a",
    "Duplicate registration",
  );
  assert.equal(state.user.status, "DISABLED");
  const restored = await restoreStudentRegistrationInTransaction(
    tx,
    actor,
    "student-a",
  );
  assert.equal(restored.accountReenabled, true);
  assert.equal(state.user.status, "ACTIVE");
  assert.equal(state.student.cancelledAt, null);
  assert.equal(state.student.cancelledById, null);
  assert.equal(state.student.cancelReason, null);
  assert.equal(
    state.audits.at(-1)?.data.action,
    "student.registration_restored",
  );
});

test("counsellors cannot restore student registrations", async () => {
  const { tx } = makeTransaction();
  await assert.rejects(
    restoreStudentRegistrationInTransaction(
      tx,
      { organizationId: "org-a", userId: "counsellor-a", role: "COUNSELLOR" },
      "student-a",
    ),
    (error: { status?: number }) => error.status === 403,
  );
});

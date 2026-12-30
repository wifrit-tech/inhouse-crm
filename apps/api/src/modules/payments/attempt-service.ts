import { randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { listActiveOrganizationIds, tenantTransaction } from "../../lib/prisma.js";
import { env } from "../../lib/tokens.js";
import { chooseAccount, lockAccounts, requireRoom } from "./receiving-accounts.js";
import { afterRegistrationPayment, findDecisionLookup, notifyRole } from "./service.js";
import { razorpayOrders, type OrderGateway, type OrderPayment } from "./razorpay-orders.js";
import { hasOpenAttempt, inRupees, limitDay, lockStudentPayments, OPEN_ATTEMPT, readRegistrationFee, REGISTRATION_FEE, toPublicFee } from "./registration-fee.js";

type Tx = Prisma.TransactionClient;
export type StudentActor = { organizationId: string; userId: string };

/** How long an unpaid attempt keeps its amount reserved. */
export const OPEN_MINUTES = { RAZORPAY: 30, BANK: 60 } as const;
/** The Razorpay window closes well before the reservation ends. */
export const CHECKOUT_SECONDS = 15 * 60;
const MINUTE = 60_000;
/** Razorpay settles every payment within three days, so an older unfinished one no longer blocks the student. */
const UNFINISHED_LIMIT_MS = 3 * 24 * 60 * MINUTE;
/** Razorpay's clock and ours may differ a little. */
const CLOCK_TOLERANCE_MS = 5_000;

const attemptSelect = {
  id: true, groupId: true, accountId: true, amount: true, status: true, failReason: true, razorpayOrderId: true, razorpayPaymentId: true,
  reference: true, paymentId: true, createdAt: true,
  account: { select: { kind: true, name: true, accountHolder: true, bankName: true, accountNumber: true, ifsc: true, upiId: true, qrFileKey: true } },
} satisfies Prisma.PaymentAttemptSelect;
type Attempt = Prisma.PaymentAttemptGetPayload<{ select: typeof attemptSelect }>;
export const isOpen = (status: string) => (OPEN_ATTEMPT as readonly string[]).includes(status);
/** The student may still send the UTR of a bank payment that was closed or reported as failed. */
export const acceptsProof = (attempt: Pick<Attempt, "status" | "paymentId"> & { account: { kind: string } }) =>
  attempt.account.kind === "BANK" && !attempt.paymentId && ["STARTED", "FAILED", "CLOSED"].includes(attempt.status);

export const writeAttemptAudit = (tx: Tx, input: { organizationId: string; studentId: string; attemptId: string; actorUserId: string | null; action: string; details?: Record<string, string> }) =>
  tx.auditLog.create({
    data: {
      organizationId: input.organizationId, actorUserId: input.actorUserId, action: `payment_attempt.${input.action}`, recordType: "PaymentAttempt",
      recordId: input.attemptId, metadata: { studentId: input.studentId, ...input.details },
    },
  });

export const requirePayingStudent = async (tx: Tx, { organizationId, userId }: StudentActor) => {
  const student = await tx.student.findFirst({
    where: { organizationId, userId },
    select: { id: true, fullName: true, cancelledAt: true, declarationAcceptedAt: true, registrationCompletedAt: true },
  });
  if (!student) throw new ApiError(403, "NOT_A_STUDENT", "This page is for students. Sign in with a student account.");
  return student;
};

const toPublicAttempt = (attempt: Attempt) => {
  const { account } = attempt;
  const waiting = attempt.status === "STARTED";
  return {
    id: attempt.id,
    amount: Number(attempt.amount),
    status: attempt.status,
    account: account.name,
    kind: account.kind,
    failReason: attempt.failReason,
    reference: attempt.reference,
    createdAt: attempt.createdAt,
    acceptsProof: acceptsProof(attempt),
    // Where to pay is shown only while this attempt is waiting for the money.
    bank: waiting && account.kind === "BANK"
      ? { holder: account.accountHolder, bankName: account.bankName, accountNumber: account.accountNumber, ifsc: account.ifsc, upiId: account.upiId, hasQr: Boolean(account.qrFileKey) }
      : null,
    // The key ID is public: Razorpay needs it in the browser. The secret never leaves the server.
    checkout: waiting && attempt.razorpayOrderId
      ? { key: env.RAZORPAY_KEY_ID ?? "", orderId: attempt.razorpayOrderId, amount: Math.round(Number(attempt.amount) * 100), timeout: CHECKOUT_SECONDS }
      : null,
  };
};

/** Everything the student's Payment section shows. It never asks Razorpay. */
export const getRegistrationPayment = (actor: StudentActor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const student = await requirePayingStudent(tx, actor);
    const fee = await readRegistrationFee(tx, organizationId, student.id);
    const attempts = await tx.paymentAttempt.findMany({ where: { organizationId, studentId: student.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50, select: attemptSelect });
    return {
      formSaved: Boolean(student.declarationAcceptedAt),
      isCancelled: Boolean(student.cancelledAt),
      isComplete: Boolean(student.registrationCompletedAt),
      hasOpenLink: Boolean(await openLink(tx, organizationId, student.id)),
      fee: toPublicFee(fee),
      attempts: attempts.map(toPublicAttempt),
    };
  });

const openLink = (tx: Tx, organizationId: string, studentId: string) =>
  tx.paymentLink.findFirst({ where: { organizationId, studentId, stage: "REGISTRATION", status: { in: ["CREATING", "ACTIVE"] } }, select: { id: true } });

/** Runs under the student's lock. Pending money counts, so two payments at once cannot pass the limit. */
const assertMayPay = async (tx: Tx, organizationId: string, student: Awaited<ReturnType<typeof requirePayingStudent>>, amount: Prisma.Decimal) => {
  if (student.cancelledAt) throw new ApiError(409, "REGISTRATION_CANCELLED", "Your registration is cancelled. Contact your counsellor.");
  if (!student.declarationAcceptedAt) throw new ApiError(409, "FORM_NOT_SAVED", "Fill in and save your registration form first.");
  if (await openLink(tx, organizationId, student.id)) throw new ApiError(409, "PAYMENT_LINK_ACTIVE", "You still have an old payment link. Pay with it, or ask your counsellor to cancel it.");
  if (await hasOpenAttempt(tx, organizationId, student.id)) throw new ApiError(409, "PAYMENT_IN_PROGRESS", "You already have a payment in progress. Finish it first.");
  await assertFits(tx, organizationId, student.id, amount);
  // Confirming a payment needs this lookup, so refuse now rather than after the student has paid.
  await findDecisionLookup(tx, organizationId, "VERIFIED");
};
export const assertFits = async (tx: Tx, organizationId: string, studentId: string, amount: Prisma.Decimal) => {
  const { remaining } = await readRegistrationFee(tx, organizationId, studentId);
  if (amount.lessThanOrEqualTo(remaining)) return;
  throw new ApiError(409, "ABOVE_REGISTRATION_FEE", remaining.greaterThan(0)
    ? `You can pay up to ${inRupees(remaining)} now. The registration fee is ${inRupees(REGISTRATION_FEE)} in total, including payments that are still being checked.`
    : `Nothing more can be paid now. The registration fee is ${inRupees(REGISTRATION_FEE)} in total, including payments that are still being checked.`);
};

const addAttempt = async (tx: Tx, actor: StudentActor, studentId: string, data: { groupId: string; accountId: string; amount: Prisma.Decimal; razorpayOrderId?: string | null }) => {
  const { organizationId } = actor;
  const { id } = await tx.paymentAttempt.create({ data: { ...data, organizationId, studentId, countedOn: limitDay() }, select: { id: true } });
  await writeAttemptAudit(tx, { organizationId, studentId, attemptId: id, actorUserId: actor.userId, action: "started", details: { accountId: data.accountId, amount: data.amount.toFixed(2) } });
  return id;
};

/** A Razorpay attempt needs an order before the student can pay. The request runs outside a transaction because it can be slow. */
const openOrder = async (actor: StudentActor, attemptId: string, gateway: OrderGateway) => {
  const { organizationId } = actor;
  const attempt = await tenantTransaction(organizationId, (tx) => tx.paymentAttempt.findFirstOrThrow({ where: { id: attemptId, organizationId }, select: attemptSelect }));
  if (attempt.account.kind !== "RAZORPAY" || attempt.razorpayOrderId) return;
  const order = await gateway.create({ receipt: attempt.id, amountInPaise: Math.round(Number(attempt.amount) * 100) }).catch(() => null);
  await tenantTransaction(organizationId, (tx) => tx.paymentAttempt.updateMany({
    where: { id: attemptId, organizationId, status: "STARTED" },
    data: order ? { razorpayOrderId: order.id } : { status: "FAILED", failReason: "Razorpay could not be reached. Nothing was charged.", finishedAt: new Date() },
  }));
};

export const startPayment = async (actor: StudentActor, value: number, gateway: OrderGateway = razorpayOrders) => {
  const { organizationId } = actor;
  await refreshOpenAttempt(actor, gateway);
  const attemptId = await tenantTransaction(organizationId, async (tx) => {
    const { id: studentId } = await requirePayingStudent(tx, actor);
    await lockStudentPayments(tx, organizationId, studentId);
    const amount = new Prisma.Decimal(value);
    await assertMayPay(tx, organizationId, await requirePayingStudent(tx, actor), amount);
    await lockAccounts(tx, organizationId);
    const account = await chooseAccount(tx, organizationId, amount);
    return addAttempt(tx, actor, studentId, { groupId: randomUUID(), accountId: account.id, amount });
  });
  await openOrder(actor, attemptId, gateway);
  return getRegistrationPayment(actor);
};

const findOwnAttempt = async (tx: Tx, actor: StudentActor, attemptId: string) => {
  const attempt = await tx.paymentAttempt.findFirst({ where: { id: attemptId, organizationId: actor.organizationId, student: { userId: actor.userId } }, select: { ...attemptSelect, studentId: true } });
  if (!attempt) throw new ApiError(404, "NOT_FOUND", "This payment was not found. Refresh the page.");
  return attempt;
};
export const readOwnAttempt = (actor: StudentActor, attemptId: string, tx?: Tx) =>
  tx ? findOwnAttempt(tx, actor, attemptId) : tenantTransaction(actor.organizationId, (own) => findOwnAttempt(own, actor, attemptId));

/** After a failure: the same account again, or the next one. Accounts that failed for this payment are not offered again. */
export const retryPayment = async (actor: StudentActor, attemptId: string, option: "SAME" | "OTHER", gateway: OrderGateway = razorpayOrders) => {
  const { organizationId } = actor;
  const before = await readOwnAttempt(actor, attemptId);
  // The bank may have confirmed the payment meanwhile. Then there is nothing to try again.
  if (before.razorpayOrderId && (await syncOrder(organizationId, before.razorpayOrderId, { actorUserId: actor.userId, gateway })) === "PAID") return getRegistrationPayment(actor);
  const nextId = await tenantTransaction(organizationId, async (tx) => {
    await lockStudentPayments(tx, organizationId, before.studentId);
    const attempt = await findOwnAttempt(tx, actor, attemptId);
    const latest = await tx.paymentAttempt.findFirst({ where: { organizationId, studentId: attempt.studentId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
    if (latest?.id !== attemptId || !["FAILED", "CLOSED"].includes(attempt.status))
      throw new ApiError(409, "PAYMENT_CHANGED", "This payment changed meanwhile. Refresh the page.");
    await assertMayPay(tx, organizationId, await requirePayingStudent(tx, actor), attempt.amount);
    await lockAccounts(tx, organizationId);
    const { groupId, amount, studentId } = attempt;
    if (option === "SAME") {
      await requireRoom(tx, organizationId, attempt.accountId, amount);
      return addAttempt(tx, actor, studentId, { groupId, amount, accountId: attempt.accountId, razorpayOrderId: attempt.razorpayOrderId });
    }
    const tried = await tx.paymentAttempt.findMany({ where: { organizationId, studentId, groupId }, select: { accountId: true } });
    const account = await chooseAccount(tx, organizationId, amount, tried.map(({ accountId }) => accountId));
    return addAttempt(tx, actor, studentId, { groupId, amount, accountId: account.id });
  });
  await openOrder(actor, nextId, gateway);
  return getRegistrationPayment(actor);
};

/** The student says the payment did not work. For Razorpay its own record decides, so a paid or pending one never fails here. */
export const reportFailure = async (actor: StudentActor, attemptId: string, reason: string, gateway: OrderGateway = razorpayOrders) => {
  const { organizationId } = actor;
  const { razorpayOrderId, studentId } = await readOwnAttempt(actor, attemptId);
  if (razorpayOrderId) await syncOrder(organizationId, razorpayOrderId, { actorUserId: actor.userId, gateway });
  await tenantTransaction(organizationId, async (tx) => {
    await lockStudentPayments(tx, organizationId, studentId);
    const attempt = await findOwnAttempt(tx, actor, attemptId);
    if (attempt.status === "PROCESSING") throw new ApiError(409, "PAYMENT_PROCESSING", "Your bank has not confirmed this payment yet. Wait a few minutes and do not pay again.");
    if (attempt.status !== "STARTED") return;
    const failReason = attempt.account.kind === "BANK" ? `Reported by the student: ${reason || "the payment failed"}` : "The payment was not completed.";
    await tx.paymentAttempt.update({ where: { id: attemptId, organizationId }, data: { status: "FAILED", failReason, finishedAt: new Date() }, select: { id: true } });
    await writeAttemptAudit(tx, { organizationId, studentId, attemptId, actorUserId: actor.userId, action: "failed" });
  });
  return getRegistrationPayment(actor);
};

export const checkPayment = async (actor: StudentActor, attemptId: string, gateway: OrderGateway = razorpayOrders) => {
  const { razorpayOrderId, status } = await readOwnAttempt(actor, attemptId);
  if (razorpayOrderId && status !== "PAID" && status !== "REVIEW") await syncOrder(actor.organizationId, razorpayOrderId, { actorUserId: actor.userId, gateway });
  return getRegistrationPayment(actor);
};

/** An attempt whose time is over must not stop the student from starting a new one. */
const refreshOpenAttempt = async (actor: StudentActor, gateway: OrderGateway) => {
  const { organizationId, userId } = actor;
  const open = await tenantTransaction(organizationId, async (tx) => {
    const attempt = await tx.paymentAttempt.findFirst({ where: { organizationId, student: { userId }, status: { in: [...OPEN_ATTEMPT] } }, select: { studentId: true, razorpayOrderId: true } });
    if (attempt) await closeUnpaid(tx, organizationId, new Date(), attempt.studentId);
    return attempt;
  });
  if (open?.razorpayOrderId) await syncOrder(organizationId, open.razorpayOrderId, { actorUserId: userId, gateway });
};

/** Bank details nobody used in time, and Razorpay attempts that never got an order. Neither can have been paid through Razorpay. */
export const closeUnpaid = async (tx: Tx, organizationId: string, now: Date, studentId?: string) => {
  const only = { organizationId, status: "STARTED" as const, razorpayOrderId: null, ...(studentId ? { studentId } : {}) };
  const before = (minutes: number) => ({ lt: new Date(now.getTime() - minutes * MINUTE) });
  await tx.paymentAttempt.updateMany({
    where: { ...only, account: { kind: "BANK" }, createdAt: before(OPEN_MINUTES.BANK) },
    data: { status: "CLOSED", failReason: "No payment details were submitted in time.", finishedAt: now },
  });
  await tx.paymentAttempt.updateMany({
    where: { ...only, account: { kind: "RAZORPAY" }, createdAt: before(5) },
    data: { status: "FAILED", failReason: "Razorpay could not be reached. Nothing was charged.", finishedAt: now },
  });
};

/** Webhook lookup: the signed event names a Razorpay order, not an organization. */
export const findOrganizationByOrder = async (razorpayOrderId: string, listOrganizations = listActiveOrganizationIds) => {
  for (const organizationId of await listOrganizations()) {
    const found = await tenantTransaction(organizationId, (tx) => tx.paymentAttempt.findFirst({ where: { organizationId, razorpayOrderId }, select: { id: true } }));
    if (found) return organizationId;
  }
  return null;
};

const loadOrder = (tx: Tx, organizationId: string, razorpayOrderId: string) =>
  tx.paymentAttempt.findMany({
    where: { organizationId, razorpayOrderId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, studentId: true, amount: true, status: true, razorpayPaymentId: true, createdAt: true },
  });
type OrderAttempt = Awaited<ReturnType<typeof loadOrder>>[number];

/**
 * The only way a Razorpay attempt gets its result. The webhook, the student's check and the background check all call it.
 * Razorpay's own record decides, so events may come twice or in any order. Returns the result of the order.
 */
export const syncOrder = async (organizationId: string, razorpayOrderId: string, options: { actorUserId?: string; gateway?: OrderGateway; now?: Date } = {}): Promise<"PAID" | "REVIEW" | "OPEN" | "NOT_PAID"> => {
  const payments = await (options.gateway ?? razorpayOrders).payments(razorpayOrderId);
  const now = options.now ?? new Date(), actorUserId = options.actorUserId ?? null;
  return tenantTransaction(organizationId, async (tx) => {
    const studentId = (await loadOrder(tx, organizationId, razorpayOrderId))[0]?.studentId;
    if (!studentId) throw new ApiError(404, "NOT_FOUND", "This payment was not found. Refresh the page.");
    await lockStudentPayments(tx, organizationId, studentId);
    const attempts = await loadOrder(tx, organizationId, razorpayOrderId);
    await tx.paymentAttempt.updateMany({ where: { organizationId, razorpayOrderId }, data: { lastCheckedAt: now } });
    const settled = attempts.find(({ status }) => status === "PAID" || status === "REVIEW");
    if (settled) return settled.status as "PAID" | "REVIEW";

    const open = attempts.find(({ status }) => isOpen(status));
    const captured = payments.find(({ status }) => status === "captured");
    if (captured) return settle(tx, { organizationId, razorpayOrderId, attempts, open, captured, actorUserId, now });
    if (!open) return "NOT_PAID";
    const finish = async (status: "PROCESSING" | "FAILED" | "CLOSED" | "STARTED", data: { failReason?: string; razorpayPaymentId?: string } = {}) => {
      if (status === open.status) return;
      const isOver = status === "FAILED" || status === "CLOSED";
      await tx.paymentAttempt.update({ where: { id: open.id, organizationId }, data: { ...data, status, finishedAt: isOver ? now : null }, select: { id: true } });
      if (isOver) await writeAttemptAudit(tx, { organizationId, studentId, attemptId: open.id, actorUserId, action: status === "FAILED" ? "failed" : "closed" });
    };
    const isRecent = ({ created_at }: OrderPayment) => created_at * 1000 > now.getTime() - UNFINISHED_LIMIT_MS;
    if (payments.some((payment) => ["created", "authorized"].includes(payment.status) && isRecent(payment))) {
      await finish("PROCESSING");
      return "OPEN";
    }
    // Each failed payment belongs to one attempt. Those of an earlier attempt say nothing about this one.
    const known = new Set(attempts.map(({ razorpayPaymentId }) => razorpayPaymentId));
    const isEarlier = ({ created_at }: OrderPayment) => attempts.length > 1 && created_at * 1000 < open.createdAt.getTime() - CLOCK_TOLERANCE_MS;
    const [failed] = payments.filter((payment) => ["failed", "refunded"].includes(payment.status) && !known.has(payment.id) && !isEarlier(payment)).sort((a, b) => b.created_at - a.created_at);
    if (failed) {
      const reason = failed.status === "refunded" ? "The bank confirmed too late, so Razorpay is returning the money." : failed.error_description ?? failed.error_reason ?? "The bank did not accept the payment.";
      await finish("FAILED", { failReason: reason.slice(0, 500), razorpayPaymentId: failed.id });
      return "NOT_PAID";
    }
    if (open.createdAt.getTime() < now.getTime() - OPEN_MINUTES.RAZORPAY * MINUTE) {
      await finish("CLOSED", { failReason: "The payment was not completed in time." });
      return "NOT_PAID";
    }
    await finish("STARTED");
    return "OPEN";
  });
};

const reviewReasonFor = async (tx: Tx, organizationId: string, attempt: OrderAttempt, razorpayOrderId: string, captured: OrderPayment, isCancelled: boolean) => {
  if (captured.order_id !== razorpayOrderId || captured.currency !== "INR" || captured.amount !== Math.round(Number(attempt.amount) * 100)) return "AMOUNT_MISMATCH";
  if (isCancelled) return "REGISTRATION_CANCELLED";
  // An open attempt already has its place in the limit. One that was closed lost it, and the student may have paid elsewhere.
  if (isOpen(attempt.status)) return null;
  return attempt.amount.greaterThan((await readRegistrationFee(tx, organizationId, attempt.studentId)).remaining) ? "ABOVE_REGISTRATION_FEE" : null;
};

const settle = async (tx: Tx, { organizationId, razorpayOrderId, attempts, open, captured, actorUserId, now }: {
  organizationId: string; razorpayOrderId: string; attempts: OrderAttempt[]; open: OrderAttempt | undefined; captured: OrderPayment; actorUserId: string | null; now: Date;
}) => {
  // A payment first reported as failed can still succeed. It then belongs to the attempt that recorded it.
  const attempt = attempts.find(({ razorpayPaymentId }) => razorpayPaymentId === captured.id) ?? open ?? attempts.at(-1)!;
  const { studentId } = attempt;
  if (open && open.id !== attempt.id) {
    await tx.paymentAttempt.update({ where: { id: open.id, organizationId }, data: { status: "CLOSED", failReason: "The earlier try was paid.", finishedAt: now }, select: { id: true } });
  }
  const student = await tx.student.findFirstOrThrow({ where: { id: studentId, organizationId }, select: { fullName: true, userId: true, cancelledAt: true, lead: { select: { assignedToId: true } } } });
  const reviewReason = await reviewReasonFor(tx, organizationId, attempt, razorpayOrderId, captured, Boolean(student.cancelledAt));
  await lockAccounts(tx, organizationId);
  const result = { razorpayPaymentId: captured.id, reference: captured.id, countedOn: limitDay(now), finishedAt: now };
  if (reviewReason) {
    await tx.paymentAttempt.update({ where: { id: attempt.id, organizationId }, data: { ...result, status: "REVIEW", reviewReason }, select: { id: true } });
    await writeAttemptAudit(tx, { organizationId, studentId, attemptId: attempt.id, actorUserId, action: "needs_review", details: { reviewReason } });
    await notifyRole(tx, organizationId, "ACCOUNTS", "payment.online_needs_review", {
      studentId,
      message: `An online payment for ${student.fullName} could not be counted (${reviewReason.toLowerCase().replaceAll("_", " ")}). Check it in Razorpay and refund it if needed.`,
    });
    return "REVIEW" as const;
  }
  const last = await tx.payment.findFirst({ where: { organizationId, studentId, stage: "REGISTRATION" }, orderBy: { attemptNo: "desc" }, select: { attemptNo: true } });
  const payment = await tx.payment.create({
    data: {
      organizationId, studentId, stage: "REGISTRATION", amount: attempt.amount, amountPaid: attempt.amount, paidOn: new Date(captured.created_at * 1000), utr: captured.id,
      proofFileKey: "", attemptNo: (last?.attemptNo ?? 0) + 1, status: "VERIFIED", verifiedAt: now, remarks: "Paid online through Razorpay",
    },
    select: { id: true },
  });
  await tx.paymentAttempt.update({ where: { id: attempt.id, organizationId }, data: { ...result, status: "PAID", failReason: null, paymentId: payment.id }, select: { id: true } });
  await writeAttemptAudit(tx, { organizationId, studentId, attemptId: attempt.id, actorUserId, action: "paid", details: { paymentId: payment.id, razorpayPaymentId: captured.id } });
  const counsellorUserId = student.lead?.assignedToId ?? null;
  await afterRegistrationPayment(tx, {
    organizationId, studentId, paymentId: payment.id, amount: attempt.amount, studentUserId: student.userId, counsellorUserId, actorUserId,
    updateAuthorId: counsellorUserId ?? student.userId!, decidedAt: now,
  });
  await notifyRole(tx, organizationId, "ACCOUNTS", "payment.online_received", {
    paymentId: payment.id, studentId, message: `${student.fullName} paid ${inRupees(attempt.amount)} online. No review is needed.`,
  });
  return "PAID" as const;
};

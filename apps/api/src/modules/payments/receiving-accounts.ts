import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { razorpayConfigured } from "./razorpay-client.js";
import { inRupees, limitDay } from "./registration-fee.js";

type Tx = Prisma.TransactionClient;
type Actor = { organizationId: string; userId: string };
export const MAX_QR_BYTES = 1024 * 1024;

const text = (max: number, message: string) => z.string().trim().max(max, message).transform((value) => value || null);
const matching = (pattern: RegExp, message: string) =>
  z.string().trim().transform((value) => value.replace(/\s+/g, "") || null).refine((value) => value === null || pattern.test(value), message);
const settings = {
  dailyLimit: z.number("Enter the daily limit.").min(1, "The daily limit must be at least ₹1.").max(99_999_999.99, "This daily limit is too high.").multipleOf(0.01, "Use at most two decimals."),
  isActive: z.boolean(),
};
const bankFields = {
  name: z.string("Enter an account name.").trim().min(1, "Enter an account name.").max(120, "The account name can have up to 120 characters."),
  accountHolder: text(120, "The account holder can have up to 120 characters."),
  bankName: text(120, "The bank name can have up to 120 characters."),
  accountNumber: matching(/^[A-Za-z0-9]{6,34}$/, "Enter a valid account number."),
  ifsc: matching(/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/, "Enter a valid IFSC code, such as HDFC0001234.").transform((value) => value?.toUpperCase() ?? null),
  upiId: matching(/^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]+$/, "Enter a valid UPI ID, such as name@bank."),
  ...settings,
};
export const newAccountSchema = z.object({ ...bankFields, accountHolder: bankFields.accountHolder.default(null), bankName: bankFields.bankName.default(null), accountNumber: bankFields.accountNumber.default(null), ifsc: bankFields.ifsc.default(null), upiId: bankFields.upiId.default(null) }).strict();
export const accountChangeSchema = z.object(bankFields).partial().strict().refine((change) => Object.keys(change).length > 0, "Change at least one field.");
export const accountOrderSchema = z.object({ accountIds: z.array(z.string().min(1).max(64)).min(1).max(100) }).strict();

const select = {
  id: true, kind: true, name: true, accountHolder: true, bankName: true, accountNumber: true, ifsc: true, upiId: true,
  qrFileKey: true, dailyLimit: true, sortOrder: true, isActive: true,
} satisfies Prisma.PaymentReceivingAccountSelect;
type Account = Prisma.PaymentReceivingAccountGetPayload<{ select: typeof select }>;
const inOrder = [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.PaymentReceivingAccountOrderByWithRelationInput[];

/** One payment at a time picks an account, so two of them cannot use the same room. Take the student's lock first. */
export const lockAccounts = (tx: Tx, organizationId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-accounts:${organizationId}`}, 0))`;

/** Money received or submitted today, and every payment that is still open. */
const readUsedToday = async (tx: Tx, organizationId: string) => {
  const rows = await tx.paymentAttempt.groupBy({
    by: ["accountId"],
    where: { organizationId, OR: [{ status: { in: ["STARTED", "PROCESSING"] } }, { status: { in: ["SUBMITTED", "PAID", "REVIEW"] }, countedOn: limitDay() }] },
    _sum: { amount: true },
  });
  return new Map(rows.map(({ accountId, _sum }) => [accountId, _sum.amount ?? new Prisma.Decimal(0)]));
};
const roomOf = (account: Account, used: Map<string, Prisma.Decimal>) =>
  Prisma.Decimal.max(0, (account.dailyLimit ?? new Prisma.Decimal(0)).minus(used.get(account.id) ?? 0));

const usableAccounts = async (tx: Tx, organizationId: string) =>
  (await tx.paymentReceivingAccount.findMany({ where: { organizationId, isActive: true }, orderBy: inOrder, select }))
    .filter(({ kind }) => kind === "BANK" || razorpayConfigured());

/**
 * The first account, in the order set by Accounts, that is on and still has room for this amount today.
 * Runs under lockAccounts. `failed` are the accounts that did not work for this payment.
 */
export const chooseAccount = async (tx: Tx, organizationId: string, amount: Prisma.Decimal, failed: readonly string[] = []) => {
  const accounts = (await usableAccounts(tx, organizationId)).filter(({ id }) => !failed.includes(id));
  if (!accounts.length)
    throw failed.length
      ? new ApiError(409, "NO_OTHER_ACCOUNT", "No other account is available for this payment. If money was deducted, do not pay again. Contact the Accounts department.")
      : new ApiError(409, "PAYMENTS_UNAVAILABLE", "Payments are not open right now. Contact the Accounts department.");
  const used = await readUsedToday(tx, organizationId);
  const account = accounts.find((item) => roomOf(item, used).greaterThanOrEqualTo(amount));
  if (account) return account;
  const most = accounts.reduce((best, item) => Prisma.Decimal.max(best, roomOf(item, used)), new Prisma.Decimal(0));
  throw new ApiError(409, "ACCOUNT_LIMIT_REACHED", most.greaterThanOrEqualTo(1)
    ? `Up to ${inRupees(most)} can be paid at once right now. Pay a smaller part, or try again tomorrow.`
    : "Today's limit for payments is reached. Try again tomorrow, or contact the Accounts department.");
};

/** For trying the same account again. */
export const requireRoom = async (tx: Tx, organizationId: string, accountId: string, amount: Prisma.Decimal) => {
  const account = (await usableAccounts(tx, organizationId)).find(({ id }) => id === accountId);
  if (!account || roomOf(account, await readUsedToday(tx, organizationId)).lessThan(amount))
    throw new ApiError(409, "ACCOUNT_NOT_AVAILABLE", "This account cannot take this payment any more. Choose another account.");
  return account;
};

const toPublic = ({ qrFileKey, dailyLimit, ...account }: Account, used: Map<string, Prisma.Decimal>) => ({
  ...account,
  dailyLimit: dailyLimit === null ? null : Number(dailyLimit),
  hasQr: Boolean(qrFileKey),
  usedToday: Number(used.get(account.id) ?? 0),
  isReady: account.kind === "BANK" || razorpayConfigured(),
});

/** Every account for the Accounts department. The one Razorpay account comes from the server settings, so its row is added here. */
export const listReceivingAccounts = ({ organizationId }: Pick<Actor, "organizationId">) =>
  tenantTransaction(organizationId, async (tx) => {
    await tx.paymentReceivingAccount.createMany({ data: [{ organizationId, kind: "RAZORPAY", name: "Razorpay" }], skipDuplicates: true });
    const used = await readUsedToday(tx, organizationId);
    return (await tx.paymentReceivingAccount.findMany({ where: { organizationId }, orderBy: inOrder, select })).map((account) => toPublic(account, used));
  });

const assertUsable = (account: Pick<Account, "kind" | "isActive" | "dailyLimit" | "upiId" | "accountNumber" | "ifsc">) => {
  if (!account.isActive) return;
  if (account.dailyLimit === null) throw new ApiError(400, "VALIDATION_ERROR", "Set a daily limit before switching this account on.");
  if (account.kind === "BANK" && !account.upiId && !(account.accountNumber && account.ifsc))
    throw new ApiError(400, "VALIDATION_ERROR", "Add a UPI ID, or an account number with its IFSC code, before switching this account on.");
};
/** The same account added twice would have its daily limit twice. */
const assertNotAdded = async (tx: Tx, organizationId: string, { accountNumber, ifsc, upiId }: Pick<Account, "accountNumber" | "ifsc" | "upiId">, exceptId = "") => {
  const same = [...(upiId ? [{ upiId: { equals: upiId, mode: "insensitive" as const } }] : []), ...(accountNumber ? [{ accountNumber, ifsc }] : [])];
  if (same.length && (await tx.paymentReceivingAccount.findFirst({ where: { organizationId, id: { not: exceptId }, OR: same }, select: { id: true } })))
    throw new ApiError(409, "ACCOUNT_EXISTS", "This bank account or UPI ID is already in the list. Change that one instead.");
};
const audit = (tx: Tx, { organizationId, userId }: Actor, action: string, account: Pick<Account, "id" | "name">, details: Record<string, string | number | boolean | string[]> = {}) =>
  tx.auditLog.create({
    data: { organizationId, actorUserId: userId, action: `payment_account.${action}`, recordType: "PaymentReceivingAccount", recordId: account.id, metadata: { name: account.name, ...details } },
  });

export const addReceivingAccount = (actor: Actor, input: z.infer<typeof newAccountSchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    assertUsable({ ...input, kind: "BANK", dailyLimit: new Prisma.Decimal(input.dailyLimit) });
    await lockAccounts(tx, organizationId);
    await assertNotAdded(tx, organizationId, input);
    const last = await tx.paymentReceivingAccount.aggregate({ where: { organizationId }, _max: { sortOrder: true } });
    const account = await tx.paymentReceivingAccount.create({ data: { ...input, organizationId, kind: "BANK", sortOrder: (last._max.sortOrder ?? 0) + 1 }, select });
    await audit(tx, actor, "added", account, { dailyLimit: input.dailyLimit, isActive: input.isActive });
    return toPublic(account, new Map());
  });

const findAccount = async (tx: Tx, organizationId: string, accountId: string) => {
  const account = await tx.paymentReceivingAccount.findFirst({ where: { id: accountId, organizationId }, select });
  if (!account) throw new ApiError(404, "NOT_FOUND", "This account was not found. Refresh the page and try again.");
  return account;
};

/** Accounts are never deleted, because old payments point to them. Switching one off only stops new payments. */
export const changeReceivingAccount = (actor: Actor, accountId: string, change: z.infer<typeof accountChangeSchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    await lockAccounts(tx, organizationId);
    const before = await findAccount(tx, organizationId, accountId);
    if (before.kind === "RAZORPAY" && Object.keys(change).some((key) => key !== "dailyLimit" && key !== "isActive"))
      throw new ApiError(400, "VALIDATION_ERROR", "Only the daily limit and the switch can be changed for Razorpay.");
    const changed = Object.entries(change).filter(([key, value]) => {
      const old = before[key as keyof typeof change];
      return old instanceof Prisma.Decimal ? !old.equals(value as number) : old !== value;
    }).map(([key]) => key);
    const after = { ...before, ...change, dailyLimit: change.dailyLimit === undefined ? before.dailyLimit : new Prisma.Decimal(change.dailyLimit) };
    assertUsable(after);
    await assertNotAdded(tx, organizationId, after, accountId);
    const account = changed.length
      ? await tx.paymentReceivingAccount.update({ where: { id: accountId, organizationId }, data: change, select })
      : before;
    // Which fields changed, not the account number itself.
    if (changed.length)
      await audit(tx, actor, "changed", account, { changed, ...(change.dailyLimit === undefined ? {} : { dailyLimit: change.dailyLimit }), ...(change.isActive === undefined ? {} : { isActive: change.isActive }) });
    return toPublic(account, await readUsedToday(tx, organizationId));
  });

export const orderReceivingAccounts = (actor: Actor, accountIds: string[]) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    await lockAccounts(tx, organizationId);
    const known = await tx.paymentReceivingAccount.findMany({ where: { organizationId }, select: { id: true } });
    if (new Set(accountIds).size !== known.length || !known.every(({ id }) => accountIds.includes(id)) || accountIds.length !== known.length)
      throw new ApiError(409, "ACCOUNTS_CHANGED", "The accounts changed meanwhile. Refresh the page and set the order again.");
    for (const [index, id] of accountIds.entries())
      await tx.paymentReceivingAccount.update({ where: { id, organizationId }, data: { sortOrder: index + 1 }, select: { id: true } });
    await tx.auditLog.create({
      data: { organizationId, actorUserId: actor.userId, action: "payment_account.order_changed", recordType: "PaymentReceivingAccount", recordId: accountIds[0]!, metadata: { accountIds } },
    });
  }).then(() => listReceivingAccounts(actor));

/** The QR picture that students scan. The upload runs outside a transaction because it can be slow. */
export const saveAccountQr = async (actor: Actor, accountId: string, file: Buffer) => {
  const { organizationId } = actor;
  const requireBank = async (tx: Tx) => {
    const account = await findAccount(tx, organizationId, accountId);
    if (account.kind !== "BANK") throw new ApiError(400, "VALIDATION_ERROR", "Razorpay shows its own QR code.");
    return account;
  };
  await tenantTransaction(organizationId, requireBank);
  const { fileKey } = await storeStudentFile({ organizationId, studentId: "payment-accounts", file, maxBytes: MAX_QR_BYTES });
  const previous = await tenantTransaction(organizationId, async (tx) => {
    await lockAccounts(tx, organizationId);
    const account = await requireBank(tx);
    await tx.paymentReceivingAccount.update({ where: { id: accountId, organizationId }, data: { qrFileKey: fileKey }, select: { id: true } });
    await audit(tx, actor, "qr_changed", account);
    return account.qrFileKey;
  }).catch(async (error: unknown) => {
    await removeStoredFile(fileKey);
    throw error;
  });
  if (previous) await removeStoredFile(previous);
  return { hasQr: true };
};

export const findAccountQr = async (organizationId: string, accountId: string) => {
  const { qrFileKey } = await tenantTransaction(organizationId, (tx) => findAccount(tx, organizationId, accountId));
  if (!qrFileKey) throw new ApiError(404, "NOT_FOUND", "This account has no QR code.");
  return qrFileKey;
};

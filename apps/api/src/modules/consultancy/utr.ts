import type { Prisma } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/** References never contain spaces, so "ABC 123" and "ABC123" are the same payment. */
export const cleanUtr = (utr: string) => utr.replace(/\s+/g, "");
const comparable = (utr: string) => cleanUtr(utr).toLowerCase();

/**
 * Consultancy and registration payments are in two tables, so no index can compare their UTRs. Whoever saves a UTR
 * takes this lock before checking the other table. Take the lock of lockStudentPayments first when both are needed.
 */
export const lockUtr = (tx: Tx, organizationId: string, utr: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payment-utr:${organizationId}:${comparable(utr)}`}, 0))`;

/** The consultancy payment with this UTR. A reversed payment gives its UTR back. */
export const findConsultancyUtr = async (tx: Tx, organizationId: string, utr: string) => {
  const [entry] = await tx.$queryRaw<Array<{ id: string; studentId: string; amount: Prisma.Decimal; receiptNumber: number }>>`
    SELECT "id", "studentId", "amount", "receiptNumber" FROM "ConsultancyEntry"
    WHERE "organizationId" = ${organizationId} AND "type" = 'PAYMENT' AND "reversedAt" IS NULL AND lower(btrim("utr")) = ${comparable(utr)}
    LIMIT 1`;
  return entry ?? null;
};
export const isUtrInConsultancy = async (tx: Tx, organizationId: string, utr: string) =>
  Boolean(await findConsultancyUtr(tx, organizationId, utr));

/** Another payment of the registration fee with this UTR that counts or is being checked. Verified ones come first. */
export const findOtherRegistrationUtr = async (tx: Tx, organizationId: string, utr: string, paymentId: string) => {
  const [payment] = await tx.$queryRaw<Array<{ id: string; studentId: string; status: "PENDING" | "VERIFIED" }>>`
    SELECT "id", "studentId", "status"::text AS "status" FROM "Payment"
    WHERE "organizationId" = ${organizationId} AND "status" IN ('PENDING', 'VERIFIED') AND "id" <> ${paymentId}
      AND lower(regexp_replace("utr", '\\s', '', 'g')) = ${comparable(utr)}
    ORDER BY "status"::text DESC LIMIT 1`;
  return payment ?? null;
};

/** Submitted and approved registration payments. A rejected one never counted, so its UTR stays free. */
export const isUtrInRegistration = async (
  tx: Tx,
  organizationId: string,
  utr: string,
) =>
  Boolean(
    (
      await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "Payment"
    WHERE "organizationId" = ${organizationId} AND "stage" = 'REGISTRATION' AND "status" IN ('PENDING', 'VERIFIED')
      AND lower(regexp_replace("utr", '\\s', '', 'g')) = ${comparable(utr)}
    LIMIT 1`
    ).length,
  );

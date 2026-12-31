import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import {
  batchBlockReason,
  visaCountdown,
  type VisaCountdown,
} from "../admissions/visa-validity.js";
import {
  batchConditions,
  DOCUMENTS_COMPLETE,
  hasApplication,
  INVITATION_RECEIVED,
  orderBy,
  studentConditions,
  TICKET_COMPLETED,
  VISA_RECEIVED,
  type BatchFilters,
} from "./filters.js";

type Tx = PrismaClient;
export type StudentList = "apply" | "assigned" | "final";

export interface BatchStudentRow {
  studentId: string;
  leadId: string | null;
  counsellor: string | null;
  source: string | null;
  branch: string;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  country: string | null;
  college: string | null;
  collegeIds: string[];
  batchId: string | null;
  batchNo: string | null;
  batchName: string | null;
  assignedAt: Date | null;
  invitationReceived: boolean;
  entryDate: Date | null;
  hasInvitationFile: boolean;
  visaReceived: boolean;
  /** Null while the visa or its entry date is missing. */
  visa: VisaCountdown | null;
  hasVisaFile: boolean;
  ticketCompleted: boolean;
  flyDate: Date | null;
  hasTicketFile: boolean;
  luggageAddedAt: Date | null;
  canAddLuggage: boolean;
  /** Why the student cannot join the batch they are listed for. Only the Add Students list fills it. */
  blockedReason: string | null;
}
/** What the query returns. The visa rules are applied to it in `toStudentRow`. */
type StoredRow = Omit<
  BatchStudentRow,
  "visa" | "canAddLuggage" | "blockedReason"
> & {
  visaReceivedOn: Date | null;
  batchDate: Date | null;
  batchFlew: boolean;
};

export interface BatchRow {
  id: string;
  batchNo: string | null;
  name: string;
  destination: string | null;
  departureDate: Date;
  capacity: number | null;
  flyStatus: "FLY" | "NOT_FLY";
  collegeId: string | null;
  college: string | null;
  managedById: string | null;
  managedBy: string | null;
  studentCount: number;
}

/**
 * One row per student. The invitation and visa belong to the student's application to the batch's own college, or for a
 * student without a batch to the given college.
 */
const studentFrom = (collegeId: string | null = null) => Prisma.sql`
  FROM "Student" s
  JOIN "Branch" br ON br."id" = s."branchId" AND br."organizationId" = s."organizationId"
  LEFT JOIN "Lead" l ON l."id" = s."leadId" AND l."organizationId" = s."organizationId"
  LEFT JOIN "LeadSource" ls ON ls."id" = l."sourceId" AND ls."organizationId" = s."organizationId"
  LEFT JOIN "User" co ON co."id" = l."assignedEmployeeId" AND co."organizationId" = s."organizationId"
  LEFT JOIN "Agent" ag ON ag."id" = s."agentId" AND ag."organizationId" = s."organizationId"
  LEFT JOIN "LookupValue" tick ON tick."id" = s."ticketStatusId" AND tick."organizationId" = s."organizationId"
  LEFT JOIN "BatchStudent" bs ON bs."studentId" = s."id" AND bs."organizationId" = s."organizationId" AND bs."cancelledAt" IS NULL
  LEFT JOIN "Batch" b ON b."id" = bs."batchId" AND b."organizationId" = s."organizationId"
  LEFT JOIN "College" bc ON bc."id" = b."collegeId" AND bc."organizationId" = s."organizationId"
  LEFT JOIN "CollegeApplication" a ON a."studentId" = s."id" AND a."organizationId" = s."organizationId"
    AND a."collegeId" = coalesce(b."collegeId", ${collegeId}::text) AND a."withdrawnAt" IS NULL
  LEFT JOIN "LookupValue" inv ON inv."id" = a."invitationStatusId" AND inv."organizationId" = s."organizationId"
  LEFT JOIN "LookupValue" vis ON vis."id" = a."visaStatusId" AND vis."organizationId" = s."organizationId"
  LEFT JOIN LATERAL (
    SELECT string_agg(c2."name", ', ' ORDER BY a2."preference") AS "names",
      string_agg(DISTINCT c2."country", ', ') AS "countries",
      array_agg(c2."id" ORDER BY a2."preference") AS "ids"
    FROM "CollegeApplication" a2
    JOIN "College" c2 ON c2."id" = a2."collegeId" AND c2."organizationId" = a2."organizationId"
    WHERE a2."studentId" = s."id" AND a2."organizationId" = s."organizationId" AND a2."withdrawnAt" IS NULL
  ) apps ON true`;
const STUDENT_FROM = studentFrom();

const STUDENT_COLUMNS = Prisma.sql`
  s."id" AS "studentId", l."id" AS "leadId", co."name" AS "counsellor",
  coalesce(ag."name", ls."name", initcap(replace(l."source"::text, '_', ' '))) AS "source",
  br."branchName" AS "branch", s."registrationId", s."fullName", s."fatherName", s."phone",
  coalesce(bc."country", apps."countries") AS "country", coalesce(bc."name", apps."names") AS "college",
  coalesce(apps."ids", ARRAY[]::text[]) AS "collegeIds",
  b."id" AS "batchId", b."batchNo", b."name" AS "batchName", bs."assignedAt",
  ${INVITATION_RECEIVED} AS "invitationReceived", a."invitationEntryDate" AS "entryDate",
  a."invitationFileKey" IS NOT NULL AS "hasInvitationFile",
  ${VISA_RECEIVED} AS "visaReceived", a."visaReceivedOn", a."visaFileKey" IS NOT NULL AS "hasVisaFile",
  ${TICKET_COMPLETED} AS "ticketCompleted", s."departureAt" AS "flyDate", s."ticketFileKey" IS NOT NULL AS "hasTicketFile",
  bs."luggageAddedAt", b."departureDate" AS "batchDate", coalesce(b."flyStatus" = 'FLY', false) AS "batchFlew"`;

const toStudentRow = (
  { visaReceivedOn, batchDate, batchFlew, ...row }: StoredRow,
  joining?: Date,
): BatchStudentRow => {
  const visa = visaCountdown({
    visaReceived: row.visaReceived,
    visaReceivedOn,
    ticketBooked: row.ticketCompleted,
    departureAt: row.flyDate,
    batchFlew,
    batchDate,
  });
  return {
    ...row,
    visa,
    canAddLuggage: Boolean(row.batchId && !row.luggageAddedAt && visa?.canFly),
    blockedReason: joining ? batchBlockReason(visa, joining) : null,
  };
};

const batchOrder = [
  Prisma.sql`length(b."batchNo")`,
  Prisma.sql`b."batchNo"`,
  Prisma.sql`b."name"`,
];
const STUDENT_SORT: Record<string, Prisma.Sql[]> = {
  leadId: [Prisma.sql`l."id"`],
  counsellor: [Prisma.sql`co."name"`],
  source: [Prisma.sql`"source"`],
  branch: [Prisma.sql`br."branchName"`],
  registrationId: [Prisma.sql`s."registrationId"`],
  fullName: [Prisma.sql`s."fullName"`],
  fatherName: [Prisma.sql`s."fatherName"`],
  country: [Prisma.sql`"country"`],
  college: [Prisma.sql`"college"`],
  batch: batchOrder,
  assignedAt: [Prisma.sql`bs."assignedAt"`],
  status: [Prisma.sql`(b."id" IS NOT NULL)`],
  invitation: [INVITATION_RECEIVED, Prisma.sql`a."invitationEntryDate"`],
  visa: [VISA_RECEIVED, Prisma.sql`a."visaReceivedOn"`],
  ticket: [TICKET_COMPLETED, Prisma.sql`s."departureAt"`],
};

/** The only test for a complete registration fee, for SQL with "Student" as `s`. */
export const REGISTRATION_PAID = Prisma.sql`s."registrationCompletedAt" IS NOT NULL`;
const READY_FOR_BATCH = Prisma.sql`(${REGISTRATION_PAID} AND ${hasApplication(Prisma.sql`true`)})`;

const listCondition = (list: StudentList) => {
  // Students already in a batch always stay visible, so nobody can disappear while holding a place.
  if (list === "apply")
    return Prisma.sql`(b."id" IS NOT NULL OR ${READY_FOR_BATCH})`;
  return list === "final"
    ? Prisma.sql`b."id" IS NOT NULL AND ${DOCUMENTS_COMPLETE}`
    : Prisma.sql`b."id" IS NOT NULL AND NOT ${DOCUMENTS_COMPLETE}`;
};
const studentWhere = (organizationId: string, conditions: Prisma.Sql[]) =>
  Prisma.sql`WHERE ${Prisma.join([Prisma.sql`s."organizationId" = ${organizationId}`, Prisma.sql`s."cancelledAt" IS NULL`, ...conditions], " AND ")}`;

const countRows = async (tx: Tx, from: Prisma.Sql, where: Prisma.Sql) => {
  const [row] = await tx.$queryRaw<
    Array<{ total: number }>
  >`SELECT count(*)::int AS "total" ${from} ${where}`;
  return row?.total ?? 0;
};

interface Slice {
  limit: number;
  offset: number;
}

const readStudents = async (
  tx: Tx,
  organizationId: string,
  conditions: Prisma.Sql[],
  filters: BatchFilters,
  slice: Slice,
  /** The batch the students would join. */
  target?: { collegeId: string; departureDate: Date },
) => {
  const from = target ? studentFrom(target.collegeId) : STUDENT_FROM;
  const where = studentWhere(organizationId, [
    ...conditions,
    ...studentConditions(filters),
  ]);
  const total = await countRows(tx, from, where);
  const rows = await tx.$queryRaw<StoredRow[]>`
    SELECT ${STUDENT_COLUMNS} ${from} ${where}
    ORDER BY ${orderBy(STUDENT_SORT, filters, Prisma.sql`bs."assignedAt" DESC NULLS LAST, s."createdAt" DESC, s."id"`)}
    LIMIT ${slice.limit} OFFSET ${slice.offset}`;
  return {
    rows: rows.map((row) => toStudentRow(row, target?.departureDate)),
    total,
  };
};

export const listBatchStudents = (
  organizationId: string,
  list: StudentList,
  filters: BatchFilters,
  slice: Slice,
) =>
  tenantTransaction(organizationId, (tx) =>
    readStudents(tx, organizationId, [listCondition(list)], filters, slice),
  );

/**
 * Students for this batch: not in any batch, paid, and with an active application to its college. A student whose visa
 * does not allow it stays listed, with the reason in `blockedReason`.
 */
export const listEligibleStudents = (
  organizationId: string,
  batch: { collegeId: string; departureDate: Date },
  filters: BatchFilters,
  slice: Slice,
) =>
  tenantTransaction(organizationId, (tx) =>
    readStudents(
      tx,
      organizationId,
      [
        Prisma.sql`b."id" IS NULL`,
        REGISTRATION_PAID,
        hasApplication(Prisma.sql`fc."id" = ${batch.collegeId}`),
      ],
      filters,
      slice,
      batch,
    ),
  );

const STUDENT_COUNT = Prisma.sql`(SELECT count(*)::int FROM "BatchStudent" cs
  JOIN "Student" st ON st."id" = cs."studentId" AND st."organizationId" = cs."organizationId" AND st."cancelledAt" IS NULL
  WHERE cs."batchId" = b."id" AND cs."organizationId" = b."organizationId" AND cs."cancelledAt" IS NULL)`;
const BATCH_FROM = Prisma.sql`
  FROM "Batch" b
  LEFT JOIN "College" bc ON bc."id" = b."collegeId" AND bc."organizationId" = b."organizationId"
  LEFT JOIN "User" mg ON mg."id" = b."managedById" AND mg."organizationId" = b."organizationId"`;
const BATCH_SORT: Record<string, Prisma.Sql[]> = {
  batchNo: batchOrder.slice(0, 2),
  name: [Prisma.sql`b."name"`],
  college: [Prisma.sql`bc."name"`],
  departureDate: [Prisma.sql`b."departureDate"`],
  studentCount: [STUDENT_COUNT],
  flyStatus: [Prisma.sql`b."flyStatus"`],
  managedBy: [Prisma.sql`mg."name"`],
};

export const listBatches = (
  organizationId: string,
  filters: BatchFilters,
  slice: Slice,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const withStudents = filters.withStudents
      ? [
          Prisma.sql`b."id" IN (SELECT b."id" ${STUDENT_FROM} ${studentWhere(organizationId, [listCondition(filters.withStudents === "FINAL" ? "final" : "assigned")])})`,
        ]
      : [];
    const where = Prisma.sql`WHERE ${Prisma.join([Prisma.sql`b."organizationId" = ${organizationId}`, ...batchConditions(filters), ...withStudents], " AND ")}`;
    const total = await countRows(tx, BATCH_FROM, where);
    const rows = await tx.$queryRaw<BatchRow[]>`
      SELECT b."id", b."batchNo", b."name", b."destination", b."departureDate", b."capacity", b."flyStatus"::text AS "flyStatus",
        b."collegeId", bc."name" AS "college", b."managedById", mg."name" AS "managedBy", ${STUDENT_COUNT} AS "studentCount"
      ${BATCH_FROM} ${where}
      ORDER BY ${orderBy(BATCH_SORT, filters, Prisma.sql`b."departureDate" DESC, b."name", b."id"`)}
      LIMIT ${slice.limit} OFFSET ${slice.offset}`;
    return { rows, total };
  });

export const batchSummary = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const [total, fly] = await Promise.all([
      tx.batch.count({ where: { organizationId } }),
      tx.batch.count({ where: { organizationId, flyStatus: "FLY" } }),
    ]);
    const count = (list: StudentList) =>
      countRows(
        tx,
        STUDENT_FROM,
        studentWhere(organizationId, [listCondition(list)]),
      );
    return {
      totalBatches: total,
      fly,
      notFly: total - fly,
      assignedStudents: await count("assigned"),
      finalStudents: await count("final"),
    };
  });

import type { HardCopyDocument } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import {
  COLLEGE,
  readStudentPage,
  STUDENT_FROM,
  type ConsultancyPerson,
  type Slice,
} from "../consultancy/student-list.js";
import type { HardCopyUser } from "./access.js";
import {
  HANDOVER_COMPLETE,
  hardCopyWhere,
  inTab,
  MANDATORY_COUNT,
  OPTIONAL_COUNT,
  RECEIVED_COUNT,
  registeredStudents,
  WITH_US,
  type HardCopyFilters,
} from "./filters.js";

export interface HardCopyRow extends ConsultancyPerson {
  college: string | null;
  cancelled: boolean;
  rack: string | null;
  /** False when the papers lie in the rack of a college the student no longer has. */
  rackMatches: boolean;
  /** The papers that are with us. The day is YYYY-MM-DD. */
  documents: Partial<
    Record<HardCopyDocument, { receivedOn: string; by: string | null }>
  >;
  received: number;
  lastReceivedOn: string | null;
  /** All mandatory papers went back to the student. An optional one may still be with us. */
  handoverComplete: boolean;
  /** The day of the last handover, when it was complete or no paper is with us. */
  handedOverOn: string | null;
}

/**
 * The colleges of student `s`, which are the racks their papers may lie in: those of the active applications, and for an
 * agent's student without one the college the agent named.
 */
export const RACK_COLLEGES = Prisma.sql`SELECT c."id", c."name", a."preference" FROM "CollegeApplication" a
    JOIN "College" c ON c."id" = a."collegeId" AND c."organizationId" = a."organizationId"
    WHERE a."organizationId" = s."organizationId" AND a."studentId" = s."id" AND a."withdrawnAt" IS NULL
  UNION ALL
  SELECT agc."id", agc."name", 1 WHERE agc."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "CollegeApplication" a
    WHERE a."organizationId" = s."organizationId" AND a."studentId" = s."id" AND a."withdrawnAt" IS NULL)`;

const RACK = Prisma.sql`(SELECT c."name" FROM "HardCopyReceipt" h
  JOIN "College" c ON c."id" = h."rackCollegeId" AND c."organizationId" = h."organizationId" WHERE ${WITH_US} LIMIT 1)`;
const LAST = Prisma.sql`(SELECT max(h."receivedOn") FROM "HardCopyReceipt" h WHERE ${WITH_US})`;
const HANDED_OVER = Prisma.sql`"DocumentHandover" dh WHERE dh."organizationId" = s."organizationId" AND dh."studentId" = s."id"`;
const COLUMNS = Prisma.sql`${COLLEGE} AS "college", s."cancelledAt" IS NOT NULL AS "cancelled", ${RACK} AS "rack",
  NOT EXISTS (SELECT 1 FROM "HardCopyReceipt" h WHERE ${WITH_US} AND h."rackCollegeId" IS NOT NULL
    AND h."rackCollegeId" NOT IN (SELECT racks."id" FROM (${RACK_COLLEGES}) racks)) AS "rackMatches",
  (SELECT coalesce(json_object_agg(h."document", json_build_object('receivedOn', to_char(h."receivedOn", 'YYYY-MM-DD'), 'by', u."name")), '{}'::json)
    FROM "HardCopyReceipt" h LEFT JOIN "User" u ON u."id" = h."receivedById" AND u."organizationId" = h."organizationId" WHERE ${WITH_US}) AS "documents",
  ${RECEIVED_COUNT}::int AS "received", to_char(${LAST}, 'YYYY-MM-DD') AS "lastReceivedOn",
  ${HANDOVER_COMPLETE} AS "handoverComplete",
  CASE WHEN ${RECEIVED_COUNT} = 0 OR ${HANDOVER_COMPLETE} THEN (SELECT to_char(max(dh."handedOverOn"), 'YYYY-MM-DD') FROM ${HANDED_OVER}) END AS "handedOverOn"`;

/** One page of a tab or of the report. Document Handover has its own `where`. */
export const listHardCopies = (
  user: HardCopyUser,
  filters: HardCopyFilters,
  slice: Slice,
  where = hardCopyWhere(user, filters),
) =>
  tenantTransaction(user.organizationId, (tx) =>
    readStudentPage<HardCopyRow>(
      tx,
      user,
      { search: filters.search, sort: filters.sort, order: filters.order },
      slice,
      {
        from: STUDENT_FROM,
        where,
        sort: {
          college: [COLLEGE],
          rack: [RACK],
          received: [RECEIVED_COUNT],
          mandatory: [MANDATORY_COUNT],
          optional: [OPTIONAL_COUNT],
          lastReceivedOn: [LAST],
        },
        columns: COLUMNS,
      },
    ),
  );

export interface HardCopyStats {
  total: number;
  received: number;
  notReceived: number;
  /** Those in `notReceived` with "Handed over on": the handover was complete, or no paper is with us any more. */
  handedOver: number;
  cancelled: number;
}
/** The cards: all students this person reaches, without filters. Each number is the total of the list with that status. */
export const hardCopyStats = (user: HardCopyUser) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const count = (condition: Prisma.Sql) =>
      Prisma.sql`(count(*) FILTER (WHERE ${condition}))::int`;
    const [row] = await tx.$queryRaw<HardCopyStats[]>`
      SELECT ${count(inTab())} AS "total", ${count(inTab("RECEIVED"))} AS "received", ${count(inTab("NOT_RECEIVED"))} AS "notReceived",
        ${count(Prisma.sql`${inTab()} AND (${HANDOVER_COMPLETE} OR (${RECEIVED_COUNT} = 0 AND EXISTS (SELECT 1 FROM ${HANDED_OVER})))`)} AS "handedOver",
        ${count(inTab("CANCELLED"))} AS "cancelled"
      ${STUDENT_FROM} ${registeredStudents(user, {})}`;
    return row!;
  });

/** Names for the filters, only those of students this person reaches. A rack is offered while papers lie in it. */
export const hardCopyReferenceData = (user: HardCopyUser) =>
  tenantTransaction(user.organizationId, async (tx) => {
    type Named = Array<{ id: string; name: string }>;
    const where = registeredStudents(user, {});
    return {
      branches:
        await tx.$queryRaw<Named>`SELECT DISTINCT br."id", br."branchName" AS "name" ${STUDENT_FROM} ${where} ORDER BY "name", br."id"`,
      colleges: await tx.$queryRaw<Named>`
        SELECT DISTINCT racks."id", racks."name" ${STUDENT_FROM} CROSS JOIN LATERAL (${RACK_COLLEGES}) racks ${where} ORDER BY racks."name", racks."id"`,
      racks: await tx.$queryRaw<Named>`
        SELECT DISTINCT c."id", c."name" ${STUDENT_FROM} JOIN "HardCopyReceipt" h ON ${WITH_US}
        JOIN "College" c ON c."id" = h."rackCollegeId" AND c."organizationId" = h."organizationId" ${where} ORDER BY c."name", c."id"`,
    };
  });

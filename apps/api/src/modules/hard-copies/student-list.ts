import {
  HARD_COPY_STATUSES,
  type HardCopyDocument,
  type HardCopyStatus,
} from "@crm/shared";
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
  hardCopyWhere,
  inTab,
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
  /** The day the papers went back to the student, while none of them is with us. */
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
const COLUMNS = Prisma.sql`${COLLEGE} AS "college", s."cancelledAt" IS NOT NULL AS "cancelled", ${RACK} AS "rack",
  NOT EXISTS (SELECT 1 FROM "HardCopyReceipt" h WHERE ${WITH_US} AND h."rackCollegeId" IS NOT NULL
    AND h."rackCollegeId" NOT IN (SELECT racks."id" FROM (${RACK_COLLEGES}) racks)) AS "rackMatches",
  (SELECT coalesce(json_object_agg(h."document", json_build_object('receivedOn', to_char(h."receivedOn", 'YYYY-MM-DD'), 'by', u."name")), '{}'::json)
    FROM "HardCopyReceipt" h LEFT JOIN "User" u ON u."id" = h."receivedById" AND u."organizationId" = h."organizationId" WHERE ${WITH_US}) AS "documents",
  ${RECEIVED_COUNT}::int AS "received", to_char(${LAST}, 'YYYY-MM-DD') AS "lastReceivedOn",
  CASE WHEN ${RECEIVED_COUNT} = 0 THEN (SELECT to_char(max(dh."handedOverOn"), 'YYYY-MM-DD') FROM "DocumentHandover" dh
    WHERE dh."organizationId" = s."organizationId" AND dh."studentId" = s."id") END AS "handedOverOn"`;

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
          lastReceivedOn: [LAST],
        },
        columns: COLUMNS,
      },
    ),
  );

/** How many students each tab would show with these filters. */
export const countTabs = (user: HardCopyUser, filters: HardCopyFilters) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const [row] = await tx.$queryRaw<Array<Record<HardCopyStatus, number>>>`
      SELECT ${Prisma.join(
        // The names come from the fixed list of tabs, never from input.
        HARD_COPY_STATUSES.map(
          (status) =>
            Prisma.sql`(count(*) FILTER (WHERE ${inTab(filters, status)}))::int AS ${Prisma.raw(`"${status}"`)}`,
        ),
      )} ${STUDENT_FROM} ${registeredStudents(user, filters)}`;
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

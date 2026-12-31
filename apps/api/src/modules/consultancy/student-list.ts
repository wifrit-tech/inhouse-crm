import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { orderBy } from "../batches/filters.js";
import type { ConsultancyUser } from "./access.js";
import {
  FEE_STATUS,
  IN_CONSULTANCY,
  SOURCE_KEY,
  SOURCE_NAME,
  studentWhere,
  type StudentFilters,
} from "./filters.js";

type Tx = Prisma.TransactionClient;
export interface Slice {
  limit: number;
  offset: number;
}
/** What every Consultancy list shows about a student. */
export interface ConsultancyPerson {
  studentId: string;
  registeredAt: Date;
  leadId: string | null;
  source: string | null;
  counsellor: string | null;
  branch: string;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  country: string | null;
}
export interface ConsultancyStudentRow extends ConsultancyPerson {
  college: string | null;
  feeStatus: "ADDED" | "PENDING" | "CANCELLED";
  totalFee: Prisma.Decimal | null;
  remarkCount: number;
}

export const STUDENT_FROM = Prisma.sql`
  FROM "Student" s
  JOIN "Branch" br ON br."id" = s."branchId" AND br."organizationId" = s."organizationId"
  LEFT JOIN "Lead" l ON l."id" = s."leadId" AND l."organizationId" = s."organizationId"
  LEFT JOIN "LeadSource" ls ON ls."id" = l."sourceId" AND ls."organizationId" = s."organizationId"
  LEFT JOIN "User" co ON co."id" = l."assignedEmployeeId" AND co."organizationId" = s."organizationId"
  LEFT JOIN "Agent" ag ON ag."id" = s."agentId" AND ag."organizationId" = s."organizationId"
  LEFT JOIN "College" agc ON agc."id" = s."agentCollegeIdSnapshot" AND agc."organizationId" = s."organizationId"
  LEFT JOIN "Country" agn ON agn."id" = s."agentCountryIdSnapshot"
  LEFT JOIN "ConsultancyAccount" ca ON ca."studentId" = s."id" AND ca."organizationId" = s."organizationId"`;
const APPLICATION_COLUMNS = Prisma.sql`
  string_agg(c."name", ', ' ORDER BY a."preference") AS "names",
  array_agg(c."name" ORDER BY a."preference") AS "byPreference", string_agg(DISTINCT c."country", ', ') AS "countries"
  FROM "CollegeApplication" a
  JOIN "College" c ON c."id" = a."collegeId" AND c."organizationId" = a."organizationId"`;
/** One lookup per student, for the few students of a page. */
const APPLICATIONS_PER_STUDENT = Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT ${APPLICATION_COLUMNS}
    WHERE a."studentId" = s."id" AND a."organizationId" = s."organizationId" AND a."withdrawnAt" IS NULL
  ) apps ON true`;
/** All at once, for sorting every student by college or country. */
const allApplications = (organizationId: string) => Prisma.sql`
  LEFT JOIN (
    SELECT a."studentId", ${APPLICATION_COLUMNS}
    WHERE a."organizationId" = ${organizationId} AND a."withdrawnAt" IS NULL
    GROUP BY a."studentId"
  ) apps ON apps."studentId" = s."id"`;
const COUNTRY = Prisma.sql`coalesce(apps."countries", agc."country", agn."name")`;
export const COLLEGE = Prisma.sql`coalesce(apps."names", agc."name")`;
export const FIRST_COLLEGE = Prisma.sql`coalesce(apps."byPreference"[1], agc."name")`;
export const SECOND_COLLEGE = Prisma.sql`apps."byPreference"[2]`;
const SORTS_WITH_COLLEGES = [
  "country",
  "college",
  "firstCollege",
  "secondCollege",
];

const PERSON_SORT: Record<string, Prisma.Sql[]> = {
  registeredAt: [Prisma.sql`s."createdAt"`],
  leadId: [Prisma.sql`l."id"`],
  source: [SOURCE_NAME],
  counsellor: [Prisma.sql`co."name"`],
  branch: [Prisma.sql`br."branchName"`],
  registrationId: [Prisma.sql`s."registrationId"`],
  fullName: [Prisma.sql`s."fullName"`],
  fatherName: [Prisma.sql`s."fatherName"`],
  country: [COUNTRY],
  totalFee: [Prisma.sql`ca."totalFee"`],
};

/** One page of students and the number of all matches. `from` starts with STUDENT_FROM and may join more to it. */
export const readStudentPage = async <Row extends ConsultancyPerson>(
  tx: Tx,
  user: ConsultancyUser,
  filters: StudentFilters,
  slice: Slice,
  {
    from,
    where,
    sort,
    columns,
  }: {
    from: Prisma.Sql;
    where: Prisma.Sql;
    sort: Record<string, Prisma.Sql[]>;
    columns: Prisma.Sql;
  },
) => {
  const [count] = await tx.$queryRaw<
    Array<{ total: number }>
  >`SELECT count(*)::int AS "total" ${from} ${where}`;
  const colleges = SORTS_WITH_COLLEGES.includes(filters.sort ?? "")
    ? allApplications(user.organizationId)
    : Prisma.empty;
  // The page is chosen first, so the details are read only for its students.
  const rows = await tx.$queryRaw<Row[]>`
    WITH "page" AS MATERIALIZED (
      SELECT s."id", row_number() OVER (ORDER BY ${orderBy({ ...PERSON_SORT, ...sort }, filters, Prisma.sql`s."createdAt" DESC, s."id"`)}) AS "position"
      ${from} ${colleges} ${where}
      ORDER BY "position" LIMIT ${slice.limit} OFFSET ${slice.offset}
    )
    SELECT s."id" AS "studentId", s."createdAt" AS "registeredAt", l."id" AS "leadId", ${SOURCE_NAME} AS "source",
      co."name" AS "counsellor", br."branchName" AS "branch", s."registrationId", s."fullName", s."fatherName", s."phone",
      ${COUNTRY} AS "country", ${columns}
    ${from} JOIN "page" ON "page"."id" = s."id" ${APPLICATIONS_PER_STUDENT}
    WHERE s."organizationId" = ${user.organizationId}
    ORDER BY "page"."position"`;
  return { rows, total: count?.total ?? 0 };
};

/** The student details of the Cons Fee screen. Check the student's scope first. */
export const readStudentDetails = async (
  tx: Tx,
  organizationId: string,
  studentId: string,
) => {
  const [row] = await tx.$queryRaw<
    Array<{
      studentId: string;
      registrationId: string;
      fullName: string;
      fatherName: string | null;
      country: string | null;
      college: string | null;
    }>
  >`
    SELECT s."id" AS "studentId", s."registrationId", s."fullName", s."fatherName", ${COUNTRY} AS "country", ${COLLEGE} AS "college"
    ${STUDENT_FROM} ${APPLICATIONS_PER_STUDENT}
    WHERE s."organizationId" = ${organizationId} AND s."id" = ${studentId}`;
  return row!;
};

/** Every student whose registration fee is complete, including cancelled ones. */
const listedWhere = (user: ConsultancyUser, filters: StudentFilters) =>
  studentWhere(user, filters, FEE_STATUS, [IN_CONSULTANCY]);

export const listConsultancyStudents = (
  user: ConsultancyUser,
  filters: StudentFilters,
  slice: Slice,
) =>
  tenantTransaction(user.organizationId, (tx) =>
    readStudentPage<ConsultancyStudentRow>(tx, user, filters, slice, {
      from: STUDENT_FROM,
      where: listedWhere(user, filters),
      sort: { college: [COLLEGE], feeStatus: [FEE_STATUS] },
      columns: Prisma.sql`${COLLEGE} AS "college", ${FEE_STATUS} AS "feeStatus", ca."totalFee",
        (SELECT count(*)::int FROM "ConsultancyRemark" r WHERE r."organizationId" = s."organizationId" AND r."studentId" = s."id") AS "remarkCount"`,
    }),
  );

/** The cards follow every filter except Fee Status, because they are the split by that status. */
export const consultancyStudentSummary = (
  user: ConsultancyUser,
  { feeStatus: _split, ...filters }: StudentFilters,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const [row] = await tx.$queryRaw<
      Array<{
        total: number;
        added: number;
        pending: number;
        cancelled: number;
      }>
    >`
      SELECT count(*)::int AS "total",
        (count(*) FILTER (WHERE ${FEE_STATUS} = 'ADDED'))::int AS "added",
        (count(*) FILTER (WHERE ${FEE_STATUS} = 'PENDING'))::int AS "pending",
        (count(*) FILTER (WHERE ${FEE_STATUS} = 'CANCELLED'))::int AS "cancelled"
      ${STUDENT_FROM} ${listedWhere(user, filters)}`;
    return row!;
  });

/** Names for the filters. Sources and counsellors are only those of students this person can see. */
export const consultancyReferenceData = (user: ConsultancyUser) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const where = studentWhere(user, { order: "asc" });
    return {
      branches: (
        await tx.branch.findMany({
          where: { organizationId },
          orderBy: { branchName: "asc" },
          select: { id: true, branchName: true },
        })
      ).map(({ id, branchName }) => ({ id, name: branchName })),
      colleges: await tx.college.findMany({
        where: { organizationId },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, country: true },
      }),
      counsellors: await tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT DISTINCT co."id", co."name" ${STUDENT_FROM} ${where} AND co."id" IS NOT NULL ORDER BY co."name", co."id"`,
      sources: await tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT DISTINCT ${SOURCE_KEY} AS "id", ${SOURCE_NAME} AS "name" ${STUDENT_FROM} ${where} AND ${SOURCE_KEY} IS NOT NULL ORDER BY "name", "id"`,
    };
  });

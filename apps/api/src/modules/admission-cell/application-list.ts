import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { statusSchema } from "../admissions/route-support.js";
import { idList, oneOf } from "../batches/filters.js";
import { REGISTRATION_PAID } from "../batches/student-list.js";
import { studentWhere } from "../consultancy/filters.js";
import { readStudentPage, STUDENT_FROM, type ConsultancyPerson } from "../consultancy/student-list.js";
import { inList } from "../documents/progress.js";
import { listFormOptions, ruleCodeSql } from "../dropdowns/options.js";
import type { AdmissionCellUser } from "./access.js";

/** 1 is the 1st College Apply, 2 the optional 2nd. The database accepts no other `preference`. */
type Choice = 1 | 2;

export const applicationListQuery = z
  .object({
    choice: z.enum(["1", "2"]).transform((value) => Number(value) as Choice),
    search: z.string().trim().max(100).optional(),
    collegeIds: idList,
    countries: idList,
    branchIds: idList,
    counsellorIds: idList,
    status: statusSchema.shape.status.optional(),
    sort: z.string().max(40).optional(),
    order: z.enum(["asc", "desc"]).default("asc"),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
type ApplicationListQuery = z.infer<typeof applicationListQuery>;
type ApplicationFilters = Partial<Pick<ApplicationListQuery, "search" | "collegeIds" | "countries" | "branchIds" | "counsellorIds" | "status">>;

export interface AdmissionCellRow extends ConsultancyPerson {
  applicationId: string;
  slug: string | null;
  appliedAt: Date;
  college: string;
  /** The country of this college. `country` holds those of both choices. */
  collegeCountry: string;
  /** The built-in code, and the name of the chosen option. */
  status: string;
  statusLabel: string | null;
  examStatus: string;
  examStatusLabel: string | null;
  officer: string | null;
  /** The student's 1st choice. Filled on the 2nd list only. */
  firstCollege: string | null;
  firstStatus: string | null;
  firstStatusLabel: string | null;
}

/** An application without a status was just created, as in the Admission portal. */
const statusCode = (status: Prisma.Sql) => Prisma.sql`coalesce(${ruleCodeSql(status)}, 'CREATED')`;
const STATUS = statusCode(Prisma.sql`st`);
const EXAM_STATUS = Prisma.sql`coalesce(${ruleCodeSql(Prisma.sql`ex`)}, 'PENDING')`;

/** The name of the chosen option, or of the one an application without a status counts as. */
const optionName = (option: Prisma.Sql, category: string, code: string) => Prisma.sql`coalesce(${option}."label",
  (SELECT d."label" FROM "LookupValue" d WHERE d."organizationId" = ap."organizationId" AND d."category" = ${category} AND d."code" = ${code}))`;
const statusName = (status: Prisma.Sql) => optionName(status, "college_application.status", "CREATED");

/**
 * One row for each active application. A student has at most one active application of each choice (unique index), so on
 * a list of one choice a student stands only once. A replaced application is withdrawn, and its replacement keeps the choice.
 */
const applicationFrom = (choice?: Choice) => Prisma.sql`${STUDENT_FROM}
  JOIN "CollegeApplication" ap ON ap."studentId" = s."id" AND ap."organizationId" = s."organizationId" AND ap."withdrawnAt" IS NULL
    ${choice ? Prisma.sql`AND ap."preference" = ${choice}` : Prisma.empty}
  JOIN "College" apc ON apc."id" = ap."collegeId" AND apc."organizationId" = s."organizationId"
  LEFT JOIN "LookupValue" st ON st."id" = ap."statusId" AND st."organizationId" = s."organizationId"
  LEFT JOIN "LookupValue" ex ON ex."id" = ap."examStatusId" AND ex."organizationId" = s."organizationId"
  LEFT JOIN "User" oc ON oc."id" = ap."assignedToId" AND oc."organizationId" = s."organizationId"
  ${choice === 2
    ? Prisma.sql`LEFT JOIN "CollegeApplication" fst ON fst."studentId" = s."id" AND fst."organizationId" = s."organizationId"
        AND fst."preference" = 1 AND fst."withdrawnAt" IS NULL
      LEFT JOIN "College" fstc ON fstc."id" = fst."collegeId" AND fstc."organizationId" = s."organizationId"
      LEFT JOIN "LookupValue" fsts ON fsts."id" = fst."statusId" AND fsts."organizationId" = s."organizationId"`
    : Prisma.empty}`;
const FIRST_STATUS = Prisma.sql`(CASE WHEN fst."id" IS NOT NULL THEN ${statusCode(Prisma.sql`fsts`)} END)`;

/** `officerApplicationAccess` in admissions/service.ts is the same rule for Prisma, so change both together. */
const officerMayOpen = ({ organizationId, userId }: AdmissionCellUser) => Prisma.sql`(ap."assignedToId" IS NULL OR ap."assignedToId" = ${userId})
  AND EXISTS (SELECT 1 FROM "EmployeeCollegeAccess" ea
    WHERE ea."organizationId" = ${organizationId} AND ea."employeeId" = ${userId} AND ea."collegeId" = ap."collegeId")`;

/**
 * The same applications as on the Applications page: registration fee complete and student not cancelled. The college and
 * country filters compare this list's own application, never the student's other choice.
 */
const applicationWhere = (user: AdmissionCellUser, f: ApplicationFilters) =>
  studentWhere(user, { search: f.search, branchIds: f.branchIds, counsellorIds: f.counsellorIds, order: "asc" }, undefined, [
    Prisma.sql`s."cancelledAt" IS NULL`,
    REGISTRATION_PAID,
    ...(user.branchIds ? [inList(Prisma.sql`s."branchId"`, user.branchIds)] : []),
    ...(user.officer ? [officerMayOpen(user)] : []),
    ...oneOf(Prisma.sql`ap."collegeId"`, f.collegeIds),
    ...oneOf(Prisma.sql`apc."country"`, f.countries),
    ...(f.status ? [Prisma.sql`(${STATUS} = ${f.status} OR st."code" = ${f.status})`] : []),
  ]);

/** The newest application first, unless another order is chosen. */
export const listAdmissionCellApplications = (user: AdmissionCellUser, { choice, page, pageSize, ...filters }: ApplicationListQuery) =>
  tenantTransaction(user.organizationId, (tx) =>
    readStudentPage<AdmissionCellRow>(
      tx,
      user,
      filters.sort ? { sort: filters.sort, order: filters.order } : { sort: "appliedAt", order: "desc" },
      { limit: pageSize, offset: (page - 1) * pageSize },
      {
        from: applicationFrom(choice),
        where: applicationWhere(user, filters),
        sort: {
          appliedAt: [Prisma.sql`ap."createdAt"`],
          applicationCollege: [Prisma.sql`apc."name"`],
          collegeCountry: [Prisma.sql`apc."country"`],
          status: [STATUS],
          examStatus: [EXAM_STATUS],
          officer: [Prisma.sql`oc."name"`],
          ...(choice === 2 ? { choiceOne: [Prisma.sql`fstc."name"`], firstStatus: [FIRST_STATUS] } : {}),
        },
        columns: Prisma.sql`ap."id" AS "applicationId", ap."slug", ap."createdAt" AS "appliedAt", apc."name" AS "college",
          apc."country" AS "collegeCountry", ${STATUS} AS "status", ${statusName(Prisma.sql`st`)} AS "statusLabel", ${EXAM_STATUS} AS "examStatus", ${optionName(Prisma.sql`ex`, "college_application.exam_status", "PENDING")} AS "examStatusLabel", oc."name" AS "officer",
          ${choice === 2 ? Prisma.sql`fstc."name" AS "firstCollege", ${FIRST_STATUS} AS "firstStatus", ${statusName(Prisma.sql`fsts`)} AS "firstStatusLabel"` : Prisma.sql`NULL AS "firstCollege", NULL AS "firstStatus", NULL AS "firstStatusLabel"`}`,
      },
    ),
  );

/** Names for the filters: only those that occur in applications this person can see. */
export const admissionCellReferenceData = (user: AdmissionCellUser) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const rows = Prisma.sql`${applicationFrom()} ${applicationWhere(user, {})}`;
    return {
      colleges: await tx.$queryRaw<Array<{ id: string; name: string; country: string }>>`
        SELECT DISTINCT apc."id", apc."name", apc."country" ${rows} ORDER BY apc."name", apc."id"`,
      branches: await tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT DISTINCT br."id", br."branchName" AS "name" ${rows} ORDER BY "name", br."id"`,
      counsellors: await tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT DISTINCT co."id", co."name" ${rows} AND co."id" IS NOT NULL ORDER BY co."name", co."id"`,
      statuses: (await listFormOptions(tx, user.organizationId, ["application-status"]))["application-status"],
    };
  });

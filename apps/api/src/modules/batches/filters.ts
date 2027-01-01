import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { ruleCodeSql } from "../dropdowns/options.js";

/** Several IDs arrive as one comma-separated value. */
export const idList = z
  .string()
  .trim()
  .transform((value) => [
    ...new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ])
  .pipe(z.array(z.string().max(128)).max(200))
  .optional();
const day = z.string().date().optional();
const filterFields = {
  search: z.string().trim().max(100).optional(),
  batchIds: idList,
  collegeIds: idList,
  countries: idList,
  branchIds: idList,
  counsellorIds: idList,
  managerIds: idList,
  sourceTypes: z.enum(["CRM", "AGENT"]).optional(),
  batchDateFrom: day,
  batchDateTo: day,
  flyDateFrom: day,
  flyDateTo: day,
  assignedFrom: day,
  assignedTo: day,
  flyStatus: z.enum(["FLY", "NOT_FLY"]).optional(),
  assignment: z.enum(["ASSIGNED", "UNASSIGNED"]).optional(),
  invitation: z.enum(["PENDING", "RECEIVED"]).optional(),
  visa: z.enum(["PENDING", "RECEIVED"]).optional(),
  ticket: z.enum(["PENDING", "COMPLETED"]).optional(),
  /** Dashboard cards: only batches with students on the Assign List or the Final List. */
  withStudents: z.enum(["ASSIGNED", "FINAL"]).optional(),
};
const sortFields = {
  sort: z.string().max(40).optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
};

export const batchListQuerySchema = z
  .object({
    ...filterFields,
    ...sortFields,
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const batchExportQuerySchema = z
  .object({
    ...filterFields,
    ...sortFields,
    format: z.enum(["xlsx", "csv", "pdf"]),
    columns: idList,
  })
  .strict();
export type BatchListQuery = z.infer<typeof batchListQuerySchema>;
export type BatchFilters = Omit<BatchListQuery, "page" | "pageSize">;

/** Timestamps are stored in UTC. Staff work in India, so whole days are counted in IST. */
export const istDay = (column: Prisma.Sql) =>
  Prisma.sql`(${column} + interval '330 minutes')::date`;

export const contains = (column: Prisma.Sql, search: string) =>
  Prisma.sql`strpos(lower(coalesce(${column}, '')), ${search.toLowerCase()}) > 0`;
export const oneOf = (column: Prisma.Sql, values: readonly string[] | undefined) =>
  values?.length
    ? [Prisma.sql`${column} IN (${Prisma.join([...values])})`]
    : [];
const between = (
  column: Prisma.Sql,
  from: string | undefined,
  to: string | undefined,
) => [
  ...(from ? [Prisma.sql`${column} >= ${from}::date`] : []),
  ...(to ? [Prisma.sql`${column} <= ${to}::date`] : []),
];
const isTrue = (condition: Prisma.Sql, wanted: boolean) =>
  wanted ? condition : Prisma.sql`(${condition}) IS NOT TRUE`;

/** The three steps that decide which list a student is on. Aliases match the FROM clause in student-list.ts. */
export const INVITATION_RECEIVED = Prisma.sql`coalesce(${ruleCodeSql(Prisma.sql`inv`)} = 'RECEIVED', false)`;
export const VISA_RECEIVED = Prisma.sql`coalesce(${ruleCodeSql(Prisma.sql`vis`)} = 'RECEIVED', false)`;
export const TICKET_COMPLETED = Prisma.sql`coalesce(${ruleCodeSql(Prisma.sql`tick`)} = 'BOOKED', false)`;
export const DOCUMENTS_COMPLETE = Prisma.sql`(${INVITATION_RECEIVED} AND ${VISA_RECEIVED} AND ${TICKET_COMPLETED})`;

/** An active application of the student, narrowed by the given college condition. */
export const hasApplication = (college: Prisma.Sql) => Prisma.sql`EXISTS (
  SELECT 1 FROM "CollegeApplication" fa
  JOIN "College" fc ON fc."id" = fa."collegeId" AND fc."organizationId" = fa."organizationId"
  WHERE fa."studentId" = s."id" AND fa."organizationId" = s."organizationId" AND fa."withdrawnAt" IS NULL AND ${college}
)`;

/** A batch decides the college of its students. Students without a batch match through their applications. */
const collegeFilter = (
  batchColumn: Prisma.Sql,
  applicationColumn: Prisma.Sql,
  values: readonly string[] | undefined,
) =>
  values?.length
    ? [
        Prisma.sql`(CASE WHEN b."collegeId" IS NOT NULL
        THEN ${batchColumn} IN (${Prisma.join([...values])})
        ELSE ${hasApplication(Prisma.sql`${applicationColumn} IN (${Prisma.join([...values])})`)} END)`,
      ]
    : [];

export const studentConditions = (f: BatchFilters): Prisma.Sql[] => [
  ...(f.search
    ? [
        Prisma.sql`(${Prisma.join(
          [
            Prisma.sql`l."id"`,
            Prisma.sql`s."registrationId"`,
            Prisma.sql`s."fullName"`,
            Prisma.sql`s."phone"`,
          ].map((column) => contains(column, f.search!)),
          " OR ",
        )})`,
      ]
    : []),
  ...oneOf(Prisma.sql`b."id"`, f.batchIds),
  ...collegeFilter(
    Prisma.sql`b."collegeId"`,
    Prisma.sql`fc."id"`,
    f.collegeIds,
  ),
  ...collegeFilter(
    Prisma.sql`bc."country"`,
    Prisma.sql`fc."country"`,
    f.countries,
  ),
  ...oneOf(Prisma.sql`s."branchId"`, f.branchIds),
  ...oneOf(Prisma.sql`co."id"`, f.counsellorIds),
  ...oneOf(Prisma.sql`b."managedById"`, f.managerIds),
  ...(f.sourceTypes
    ? [isTrue(Prisma.sql`s."agentId" IS NOT NULL`, f.sourceTypes === "AGENT")]
    : []),
  ...between(
    Prisma.sql`b."departureDate"::date`,
    f.batchDateFrom,
    f.batchDateTo,
  ),
  ...between(istDay(Prisma.sql`s."departureAt"`), f.flyDateFrom, f.flyDateTo),
  ...between(istDay(Prisma.sql`bs."assignedAt"`), f.assignedFrom, f.assignedTo),
  ...(f.flyStatus
    ? [Prisma.sql`b."flyStatus" = ${f.flyStatus}::"BatchFlyStatus"`]
    : []),
  ...(f.assignment
    ? [isTrue(Prisma.sql`b."id" IS NOT NULL`, f.assignment === "ASSIGNED")]
    : []),
  ...(f.invitation
    ? [isTrue(INVITATION_RECEIVED, f.invitation === "RECEIVED")]
    : []),
  ...(f.visa ? [isTrue(VISA_RECEIVED, f.visa === "RECEIVED")] : []),
  ...(f.ticket ? [isTrue(TICKET_COMPLETED, f.ticket === "COMPLETED")] : []),
];

export const batchConditions = (f: BatchFilters): Prisma.Sql[] => [
  ...(f.search
    ? [
        Prisma.sql`(${Prisma.join(
          [
            Prisma.sql`b."batchNo"`,
            Prisma.sql`b."name"`,
            Prisma.sql`bc."name"`,
          ].map((column) => contains(column, f.search!)),
          " OR ",
        )})`,
      ]
    : []),
  ...oneOf(Prisma.sql`b."id"`, f.batchIds),
  ...oneOf(Prisma.sql`b."collegeId"`, f.collegeIds),
  ...oneOf(Prisma.sql`bc."country"`, f.countries),
  ...oneOf(Prisma.sql`b."managedById"`, f.managerIds),
  ...between(
    Prisma.sql`b."departureDate"::date`,
    f.batchDateFrom,
    f.batchDateTo,
  ),
  ...(f.flyStatus
    ? [Prisma.sql`b."flyStatus" = ${f.flyStatus}::"BatchFlyStatus"`]
    : []),
];

/** Sorting accepts only the listed columns. Anything else falls back to the default order. */
export const orderBy = (
  columns: Readonly<Record<string, Prisma.Sql[]>>,
  f: BatchFilters,
  fallback: Prisma.Sql,
) => {
  const chosen =
    f.sort && Object.hasOwn(columns, f.sort) ? columns[f.sort]! : undefined;
  if (!chosen) return fallback;
  const direction =
    f.order === "desc"
      ? Prisma.sql`DESC NULLS LAST`
      : Prisma.sql`ASC NULLS LAST`;
  return Prisma.sql`${Prisma.join(chosen.map((column) => Prisma.sql`${column} ${direction}`))}, ${fallback}`;
};

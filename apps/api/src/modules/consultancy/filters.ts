import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { contains, hasApplication, idList, oneOf } from "../batches/filters.js";
import type { ConsultancyUser } from "./access.js";

const day = z.string().date().optional();
const filterFields = {
  search: z.string().trim().max(100).optional(),
  registeredFrom: day,
  registeredTo: day,
  branchIds: idList,
  counsellorIds: idList,
  countries: idList,
  collegeIds: idList,
  /** Keys from the reference data, such as `source:<id>` or `agent:<id>`. */
  sources: idList,
};
const sortFields = {
  sort: z.string().max(40).optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
};

/** Every Consultancy list has the same filters. Only the values of its status differ. */
const querySchemas = <Status extends z.ZodType<string | undefined>>(feeStatus: Status) => {
  const fields = { ...filterFields, feeStatus, ...sortFields };
  return {
    list: z
      .object({
        ...fields,
        page: z.coerce.number().int().min(1).max(100_000).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(20),
      })
      .strict(),
    summary: z.object(fields).strict(),
    export: z.object({ ...fields, format: z.enum(["xlsx", "csv", "pdf"]), columns: idList }).strict(),
  };
};
export const studentQueries = querySchemas(z.enum(["ADDED", "PENDING", "CANCELLED"]).optional());
export const receivableQueries = querySchemas(z.enum(["PAID", "DUES"]).optional());
export const cancelledQueries = querySchemas(z.enum(["PAID", "UNPAID"]).optional());
export type StudentFilters = Omit<z.infer<typeof studentQueries.summary>, "feeStatus"> & { feeStatus?: string | undefined };

/** Where the student came from: an agent, a lead source, or the general type of an older lead. */
export const SOURCE_KEY = Prisma.sql`(CASE
  WHEN ag."id" IS NOT NULL THEN 'agent:' || ag."id"
  WHEN ls."id" IS NOT NULL THEN 'source:' || ls."id"
  WHEN l."source" IS NOT NULL THEN 'type:' || l."source"::text END)`;
/** A lead added by hand keeps only the general type, so it gets the current name of that built-in source. */
export const SOURCE_NAME = Prisma.sql`coalesce(ag."name", ls."name",
  (SELECT src."name" FROM "LeadSource" src WHERE src."organizationId" = s."organizationId" AND src."code" = l."source"::text), initcap(replace(l."source"::text, '_', ' ')))`;

/** Agent students name one college before they have an application. It counts only until then. */
const collegeFilter = (application: Prisma.Sql, agentCollege: Prisma.Sql, values: readonly string[] | undefined) =>
  values?.length
    ? [
        Prisma.sql`(${hasApplication(Prisma.sql`${application} IN (${Prisma.join([...values])})`)}
          OR (${agentCollege} IN (${Prisma.join([...values])}) AND NOT ${hasApplication(Prisma.sql`true`)}))`,
      ]
    : [];

/**
 * Consultancy starts when the registration fee is complete. Students who got a consultancy fee before that rule stay,
 * so no saved amount disappears from the lists.
 */
export const IN_CONSULTANCY = Prisma.sql`(s."registrationCompletedAt" IS NOT NULL OR ca."studentId" IS NOT NULL)`;

/** Every student falls into exactly one of these, so the three cards add up to the total. */
export const FEE_STATUS = Prisma.sql`(CASE WHEN s."cancelledAt" IS NOT NULL THEN 'CANCELLED'
  WHEN ca."studentId" IS NOT NULL THEN 'ADDED' ELSE 'PENDING' END)`;

/** Dates are stored in UTC, and staff choose whole days in India. */
const registeredBetween = (from: string | undefined, to: string | undefined) => [
  ...(from ? [Prisma.sql`s."createdAt" >= ${from}::date - interval '330 minutes'`] : []),
  ...(to ? [Prisma.sql`s."createdAt" < ${to}::date + interval '1 day' - interval '330 minutes'`] : []),
];

/**
 * The table aliases are those of STUDENT_FROM in student-list.ts. A list with its own status passes the expression
 * for it, and the students it is limited to.
 */
export const studentWhere = (user: ConsultancyUser, f: StudentFilters, status = FEE_STATUS, only: Prisma.Sql[] = []) =>
  Prisma.sql`WHERE ${Prisma.join(
    [
      Prisma.sql`s."organizationId" = ${user.organizationId}`,
      ...only,
      ...(user.ownOnly ? [Prisma.sql`l."assignedEmployeeId" = ${user.userId}`] : []),
      ...(f.search
        ? [
            Prisma.sql`(${Prisma.join(
              [Prisma.sql`l."id"`, Prisma.sql`s."registrationId"`, Prisma.sql`s."fullName"`, Prisma.sql`s."fatherName"`, Prisma.sql`s."phone"`]
                .map((column) => contains(column, f.search!)),
              " OR ",
            )})`,
          ]
        : []),
      ...registeredBetween(f.registeredFrom, f.registeredTo),
      ...oneOf(Prisma.sql`s."branchId"`, f.branchIds),
      ...oneOf(Prisma.sql`l."assignedEmployeeId"`, f.counsellorIds),
      ...oneOf(SOURCE_KEY, f.sources),
      ...collegeFilter(Prisma.sql`fc."id"`, Prisma.sql`agc."id"`, f.collegeIds),
      ...collegeFilter(Prisma.sql`fc."country"`, Prisma.sql`coalesce(agc."country", agn."name")`, f.countries),
      ...(f.feeStatus ? [Prisma.sql`${status} = ${f.feeStatus}`] : []),
    ],
    " AND ",
  )}`;

import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import { between, contains, day, idList, isTrue, istDay, oneOf } from "../batches/filters.js";

export const TRANSLATION_STATUSES = ["PENDING", "APPLIED", "RECEIVED"] as const;
export type TranslationStatus = (typeof TRANSLATION_STATUSES)[number];

const filterFields = {
  search: z.string().trim().max(100).optional(),
  dateFrom: day,
  dateTo: day,
  sourceTypes: z.enum(["CRM", "AGENT"]).optional(),
  counsellorIds: idList,
  branchIds: idList,
  countries: idList,
  collegeIds: idList,
  collegeType: z.enum(["SELF", "OTHER", "NOT_SET"]).optional(),
  statuses: idList.pipe(z.array(z.enum(TRANSLATION_STATUSES)).optional()),
  translatorIds: idList,
};
const sortFields = { sort: z.string().max(40).optional(), order: z.enum(["asc", "desc"]).default("asc") };

export const translationListQuerySchema = z
  .object({
    ...filterFields,
    ...sortFields,
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const translationExportQuerySchema = z
  .object({ ...filterFields, ...sortFields, format: z.enum(["xlsx", "csv", "pdf"]), columns: idList })
  .strict();
export type TranslationFilters = Omit<z.infer<typeof translationListQuerySchema>, "page" | "pageSize">;

/** Aliases match the FROM clause in list.ts. */
export const STATUS = Prisma.sql`coalesce(t."status"::text, 'PENDING')`;
/** When the student reached the current status. For a pending student that is the registration. */
export const STATUS_AT = Prisma.sql`coalesce(t."receivedAt", t."appliedAt", s."createdAt")`;

export const translationConditions = (f: TranslationFilters): Prisma.Sql[] => [
  ...(f.search
    ? [Prisma.sql`(${Prisma.join([Prisma.sql`l."id"`, Prisma.sql`s."registrationId"`, Prisma.sql`s."fullName"`, Prisma.sql`s."phone"`].map((column) => contains(column, f.search!)), " OR ")})`]
    : []),
  ...between(istDay(STATUS_AT), f.dateFrom, f.dateTo),
  ...(f.sourceTypes ? [isTrue(Prisma.sql`s."agentId" IS NOT NULL`, f.sourceTypes === "AGENT")] : []),
  ...oneOf(Prisma.sql`co."id"`, f.counsellorIds),
  ...oneOf(Prisma.sql`s."branchId"`, f.branchIds),
  ...oneOf(Prisma.sql`c."country"`, f.countries),
  ...oneOf(Prisma.sql`c."id"`, f.collegeIds),
  ...(f.collegeType
    ? [f.collegeType === "NOT_SET" ? Prisma.sql`c."collegeType" IS NULL` : Prisma.sql`c."collegeType"::text = ${f.collegeType}`]
    : []),
  ...oneOf(STATUS, f.statuses),
  ...oneOf(Prisma.sql`t."translatorId"`, f.translatorIds),
];

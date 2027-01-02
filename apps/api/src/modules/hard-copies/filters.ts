import { z } from "zod";
import {
  HARD_COPY_DOCUMENTS,
  MANDATORY_HARD_COPIES,
  OPTIONAL_HARD_COPIES,
  HARD_COPY_STATUSES,
  type HardCopyDocument,
  type HardCopyStatus,
} from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { idList, oneOf } from "../batches/filters.js";
import { REGISTRATION_PAID } from "../batches/student-list.js";
import { studentWhere } from "../consultancy/filters.js";
import { withinReach, type HardCopyUser } from "./access.js";

const day = z.string().date().optional();
const fields = {
  search: z.string().trim().max(100).optional(),
  /** Without it, every active student. */
  status: z.enum(HARD_COPY_STATUSES).optional(),
  branchIds: idList,
  collegeIds: idList,
  rackIds: idList,
  /** In Not Received: one of these is still missing. Everywhere else: one of these was received. */
  documents: idList.pipe(z.array(z.enum(HARD_COPY_DOCUMENTS)).optional()),
  /** The day a document was received. */
  from: day,
  to: day,
  sort: z.string().max(40).optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
};
export const listQuery = z
  .object({
    ...fields,
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
export const summaryQuery = z.object(fields).strict();
export const exportQuery = z
  .object({
    ...fields,
    format: z.enum(["xlsx", "csv", "pdf"]),
    columns: idList,
  })
  .strict();
export type HardCopyFilters = z.infer<typeof summaryQuery>;

/** The papers of student `s` that are with us now. */
export const WITH_US = Prisma.sql`h."organizationId" = s."organizationId" AND h."studentId" = s."id" AND h."removedAt" IS NULL`;
/** They are counted for one student at a time with the index, on purpose. See `documentConditions` in the Documents module. */
const countWithUs = (conditions: Prisma.Sql[] = []) =>
  Prisma.sql`(SELECT count(*) FROM "HardCopyReceipt" h WHERE ${Prisma.join([WITH_US, ...conditions], " AND ")})`;
export const RECEIVED_COUNT = countWithUs();

const isDocument = (documents: readonly HardCopyDocument[]) =>
  Prisma.sql`h."document" IN (${Prisma.join(documents.map((document) => Prisma.sql`${document}::"HardCopyDocument"`))})`;

export const MANDATORY_COUNT = countWithUs([isDocument(MANDATORY_HARD_COPIES)]);
export const OPTIONAL_COUNT = countWithUs([isDocument(OPTIONAL_HARD_COPIES)]);
/** All mandatory papers are with us: the SQL form of `complete` in `hardCopyProgress`. */
export const IS_COMPLETE = Prisma.sql`${MANDATORY_COUNT} = ${MANDATORY_HARD_COPIES.length}::int`;

/**
 * One handover gave all mandatory papers back, and none of them came in again. The student is then complete, whatever
 * optional paper is still with us.
 */
export const HANDOVER_COMPLETE = Prisma.sql`(${MANDATORY_COUNT} = 0 AND EXISTS (SELECT 1 FROM "HardCopyReceipt" h
  WHERE h."organizationId" = s."organizationId" AND h."studentId" = s."id" AND h."handoverId" IS NOT NULL AND ${isDocument(MANDATORY_HARD_COPIES)}
  GROUP BY h."handoverId" HAVING count(DISTINCT h."document") = ${MANDATORY_HARD_COPIES.length}::int))`;

/** Everything that depends on the papers. Nothing is stored about the tabs, so a student is always in the right one. */
const paperConditions = (
  { documents, rackIds, from, to }: HardCopyFilters,
  status: HardCopyStatus | undefined,
) => {
  const chosen = documents?.length ? documents : undefined;
  const missing = status === "NOT_RECEIVED" ? chosen : undefined;
  // A date, a rack and a document must fit the same paper.
  const paper = [
    ...(chosen && !missing ? [isDocument(chosen)] : []),
    ...oneOf(Prisma.sql`h."rackCollegeId"`, rackIds),
    ...(from ? [Prisma.sql`h."receivedOn" >= ${from}::date`] : []),
    ...(to ? [Prisma.sql`h."receivedOn" <= ${to}::date`] : []),
  ];
  return [
    status === "CANCELLED"
      ? Prisma.sql`s."cancelledAt" IS NOT NULL AND ${RECEIVED_COUNT} > 0`
      : Prisma.sql`s."cancelledAt" IS NULL`,
    ...(status === "RECEIVED" ? [IS_COMPLETE] : []),
    ...(status === "NOT_RECEIVED" ? [Prisma.sql`NOT (${IS_COMPLETE})`] : []),
    ...(missing
      ? [
          Prisma.sql`${countWithUs([isDocument(missing)])} < ${new Set(missing).size}::int`,
        ]
      : []),
    ...(paper.length ? [Prisma.sql`${countWithUs(paper)} > 0`] : []),
  ];
};

/** Registered students this person reaches, with the filters that do not depend on the papers. */
export const registeredStudents = (
  user: HardCopyUser,
  { search, branchIds, collegeIds }: Partial<HardCopyFilters>,
  only: Prisma.Sql[] = [],
) =>
  studentWhere(
    user,
    { search, branchIds, collegeIds, order: "asc" },
    undefined,
    [REGISTRATION_PAID, ...withinReach(user), ...only],
  );

export const hardCopyWhere = (user: HardCopyUser, filters: HardCopyFilters) =>
  registeredStudents(user, filters, paperConditions(filters, filters.status));

/** The condition of a list without other filters, for counting several lists at once. Without a status: all active students. */
export const inTab = (status?: HardCopyStatus) =>
  Prisma.sql`(${Prisma.join(paperConditions({ order: "asc" }, status), " AND ")})`;

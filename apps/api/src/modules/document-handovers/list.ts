import { z } from "zod";
import { HANDOVER_STATUSES, type HandoverRelation, type HandoverStatus, type HardCopyDocument } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { contains, idList, istDay, oneOf } from "../batches/filters.js";
import { studentWhere } from "../consultancy/filters.js";
import { STUDENT_FROM, type Slice } from "../consultancy/student-list.js";
import { withinReach, type HardCopyUser } from "../hard-copies/access.js";
import { HANDOVER_COMPLETE, IS_COMPLETE, RECEIVED_COUNT, WITH_US } from "../hard-copies/filters.js";
import { listHardCopies } from "../hard-copies/student-list.js";

const day = z.string().date().optional();
const page = {
  search: z.string().trim().max(100).optional(),
  branchIds: idList,
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
export const withUsQuery = z
  .object({ ...page, status: z.enum(HANDOVER_STATUSES).default("READY"), rackIds: idList, sort: z.string().max(40).optional(), order: z.enum(["asc", "desc"]).default("asc") })
  .strict();
export const historyQuery = z.object({ ...page, from: day, to: day }).strict();

/**
 * Students with papers in the office. READY has those with all mandatory ones, and every cancelled student, because their
 * papers have to go back too. INCOMPLETE has the others. A student whose handover is complete is in neither: an optional paper
 * that stayed with us is only a record, by the owner's choice.
 */
export const hasPapers = (status: HandoverStatus) =>
  status === "READY"
    ? Prisma.sql`(${IS_COMPLETE} OR (s."cancelledAt" IS NOT NULL AND ${RECEIVED_COUNT} > 0 AND NOT ${HANDOVER_COMPLETE}))`
    : Prisma.sql`(s."cancelledAt" IS NULL AND ${RECEIVED_COUNT} > 0 AND NOT (${IS_COMPLETE}) AND NOT ${HANDOVER_COMPLETE})`;

export const listStudentsWithPapers = (user: HardCopyUser, query: z.infer<typeof withUsQuery>, slice: Slice) => {
  const { search, status, branchIds, rackIds, sort, order } = query;
  return listHardCopies(
    user,
    { search, sort, order },
    slice,
    studentWhere(user, { search, branchIds, order }, undefined, [
      hasPapers(status),
      ...(rackIds?.length ? [Prisma.sql`EXISTS (SELECT 1 FROM "HardCopyReceipt" h WHERE ${Prisma.join([WITH_US, ...oneOf(Prisma.sql`h."rackCollegeId"`, rackIds)], " AND ")})`] : []),
      ...withinReach(user),
    ]),
  );
};

export interface HandoverRow {
  handoverId: string;
  receiptNo: string;
  studentId: string;
  registrationId: string;
  studentName: string;
  branch: string;
  documents: HardCopyDocument[];
  handedOverOn: string;
  createdAt: Date;
  staffName: string;
  parentName: string;
  parentRelation: HandoverRelation;
}

/** The handovers of the students this person reaches now. */
export const handoversWhere = (user: HardCopyUser, { branchIds, only = [] }: { branchIds?: string[] | undefined; only?: Prisma.Sql[] }) => Prisma.sql`${STUDENT_FROM}
      JOIN "DocumentHandover" dh ON dh."studentId" = s."id" AND dh."organizationId" = s."organizationId"
      ${studentWhere(user, { branchIds, order: "asc" }, undefined, [...withinReach(user), ...only])}`;
/** The days are those in India, for the history and for the cards. */
export const handedOverBetween = (from: string | undefined, to: string | undefined) => [
  ...(from ? [Prisma.sql`${istDay(Prisma.sql`dh."createdAt"`)} >= ${from}::date`] : []),
  ...(to ? [Prisma.sql`${istDay(Prisma.sql`dh."createdAt"`)} <= ${to}::date`] : []),
];

/** Every handover, newest first. The names are those on the receipt. */
export const listHandovers = (user: HardCopyUser, { search, branchIds, from, to }: z.infer<typeof historyQuery>, { limit, offset }: Slice) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const found = handoversWhere(user, {
      branchIds,
      only: [
        ...(search
          ? [
              Prisma.sql`(${Prisma.join(
                [Prisma.sql`dh."receiptNo"`, Prisma.sql`dh."studentName"`, Prisma.sql`s."fullName"`, Prisma.sql`s."fatherName"`, Prisma.sql`s."registrationId"`, Prisma.sql`s."phone"`]
                  .map((column) => contains(column, search)),
                " OR ",
              )})`,
            ]
          : []),
        ...handedOverBetween(from, to),
      ],
    });
    const [count] = await tx.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS "total" ${found}`;
    const rows = await tx.$queryRaw<HandoverRow[]>`
      SELECT dh."id" AS "handoverId", dh."receiptNo", s."id" AS "studentId", s."registrationId", dh."studentName", br."branchName" AS "branch",
        (SELECT coalesce(json_agg(h."document" ORDER BY h."document"), '[]'::json) FROM "HardCopyReceipt" h
          WHERE h."handoverId" = dh."id" AND h."organizationId" = dh."organizationId") AS "documents",
        to_char(dh."handedOverOn", 'YYYY-MM-DD') AS "handedOverOn", dh."createdAt", dh."staffName", dh."parentName", dh."parentRelation"::text AS "parentRelation"
      ${found} ORDER BY dh."createdAt" DESC, dh."id" LIMIT ${limit} OFFSET ${offset}`;
    return { rows, total: count?.total ?? 0 };
  });

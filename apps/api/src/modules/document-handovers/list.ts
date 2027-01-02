import { z } from "zod";
import type { HandoverRelation, HardCopyDocument } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { contains, idList, istDay, oneOf } from "../batches/filters.js";
import { studentWhere } from "../consultancy/filters.js";
import { STUDENT_FROM, type Slice } from "../consultancy/student-list.js";
import { withinReach, type HardCopyUser } from "../hard-copies/access.js";
import { RECEIVED_COUNT, WITH_US } from "../hard-copies/filters.js";
import { listHardCopies } from "../hard-copies/student-list.js";

const day = z.string().date().optional();
const page = {
  search: z.string().trim().max(100).optional(),
  branchIds: idList,
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
export const withUsQuery = z
  .object({ ...page, rackIds: idList, sort: z.string().max(40).optional(), order: z.enum(["asc", "desc"]).default("asc") })
  .strict();
export const historyQuery = z.object({ ...page, from: day, to: day }).strict();

/** Students with at least one paper in the office. Cancelled ones too, because their papers also have to go back. */
export const listStudentsWithPapers = (user: HardCopyUser, query: z.infer<typeof withUsQuery>, slice: Slice) => {
  const { search, branchIds, rackIds, sort, order } = query;
  return listHardCopies(
    user,
    { search, sort, order },
    slice,
    studentWhere(user, { search, branchIds, order }, undefined, [
      Prisma.sql`${RECEIVED_COUNT} > 0`,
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

/** Every handover of the students this person reaches now, newest first. The names are those on the receipt. */
export const listHandovers = (user: HardCopyUser, { search, branchIds, from, to }: z.infer<typeof historyQuery>, { limit, offset }: Slice) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const found = Prisma.sql`${STUDENT_FROM}
      JOIN "DocumentHandover" dh ON dh."studentId" = s."id" AND dh."organizationId" = s."organizationId"
      ${studentWhere(user, { branchIds, order: "asc" }, undefined, [
        ...withinReach(user),
        ...(search
          ? [
              Prisma.sql`(${Prisma.join(
                [Prisma.sql`dh."receiptNo"`, Prisma.sql`dh."studentName"`, Prisma.sql`s."fullName"`, Prisma.sql`s."fatherName"`, Prisma.sql`s."registrationId"`, Prisma.sql`s."phone"`]
                  .map((column) => contains(column, search)),
                " OR ",
              )})`,
            ]
          : []),
        ...(from ? [Prisma.sql`${istDay(Prisma.sql`dh."createdAt"`)} >= ${from}::date`] : []),
        ...(to ? [Prisma.sql`${istDay(Prisma.sql`dh."createdAt"`)} <= ${to}::date`] : []),
      ])}`;
    const [count] = await tx.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS "total" ${found}`;
    const rows = await tx.$queryRaw<HandoverRow[]>`
      SELECT dh."id" AS "handoverId", dh."receiptNo", s."id" AS "studentId", s."registrationId", dh."studentName", br."branchName" AS "branch",
        (SELECT coalesce(json_agg(h."document" ORDER BY h."document"), '[]'::json) FROM "HardCopyReceipt" h
          WHERE h."handoverId" = dh."id" AND h."organizationId" = dh."organizationId") AS "documents",
        to_char(dh."handedOverOn", 'YYYY-MM-DD') AS "handedOverOn", dh."createdAt", dh."staffName", dh."parentName", dh."parentRelation"::text AS "parentRelation"
      ${found} ORDER BY dh."createdAt" DESC, dh."id" LIMIT ${limit} OFFSET ${offset}`;
    return { rows, total: count?.total ?? 0 };
  });

import { istDay } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { studentWhere } from "../consultancy/filters.js";
import { STUDENT_FROM } from "../consultancy/student-list.js";
import { withinReach, type HardCopyUser } from "../hard-copies/access.js";
import { handedOverBetween, handoversWhere, hasPapers } from "./list.js";

const count = (...conditions: Prisma.Sql[]) => Prisma.sql`(count(*) FILTER (WHERE ${Prisma.join(conditions, " AND ")}))::int`;

/**
 * The cards: all students this person reaches, without filters. Each number is the total of the list it opens, because both
 * use the same conditions. The days come from here too, so the page never asks for another day than the one counted.
 */
export const handoverStats = (user: HardCopyUser, now = new Date()) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const today = istDay(now), monthStart = `${today.slice(0, 7)}-01`;
    const [students] = await tx.$queryRaw<Array<{ ready: number; cancelled: number; incomplete: number }>>`
      SELECT ${count(hasPapers("READY"))} AS "ready", ${count(hasPapers("READY"), Prisma.sql`s."cancelledAt" IS NOT NULL`)} AS "cancelled",
        ${count(hasPapers("INCOMPLETE"))} AS "incomplete"
      ${STUDENT_FROM} ${studentWhere(user, { order: "asc" }, undefined, withinReach(user))}`;
    const [handovers] = await tx.$queryRaw<Array<{ handedOverToday: number; handedOverThisMonth: number; handedOverTotal: number }>>`
      SELECT ${count(...handedOverBetween(today, today))} AS "handedOverToday", ${count(...handedOverBetween(monthStart, today))} AS "handedOverThisMonth",
        count(*)::int AS "handedOverTotal"
      ${handoversWhere(user, {})}`;
    return { ...students!, ...handovers!, today, monthStart };
  });

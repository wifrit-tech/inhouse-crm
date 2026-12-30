import { DOCUMENT_STEPS, type DocumentStepId } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { STUDENT_FROM } from "../consultancy/student-list.js";
import type { DocumentUser } from "./access.js";
import { documentStudentWhere } from "./filters.js";
import {
  countedTypeIds,
  inList,
  newestDocuments,
  readCatalog,
} from "./progress.js";

export interface StepCounts {
  /** Students who have reached the step. */
  students: number;
  completed: number;
  partial: number;
  notUploaded: number;
}
export interface StepReportRow {
  id: string | null;
  name: string | null;
  steps: Record<DocumentStepId, StepCounts>;
}
const GROUPS = {
  branch: { id: Prisma.sql`br."id"`, name: Prisma.sql`br."branchName"` },
  counsellor: { id: Prisma.sql`co."id"`, name: Prisma.sql`co."name"` },
};

/** For each branch or counsellor, how many students stand where in each step. One query for the whole report. */
export const stepReport = (
  user: DocumentUser,
  {
    branchIds,
    groupBy,
  }: { branchIds?: string[] | undefined; groupBy: keyof typeof GROUPS },
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const catalog = await readCatalog(tx, organizationId);
    const verified = inList(Prisma.sql`n."statusId"`, catalog.verifiedIds);
    const steps = catalog.steps.map(({ id, types }, i) => ({
      id,
      required: types.length,
      ofStep: inList(
        Prisma.sql`n."docTypeId"`,
        types.map((type) => type.id),
      ),
      // The names are made from the position, never from input.
      uploaded: Prisma.raw(`"uploaded${i}"`),
      verified: Prisma.raw(`"verified${i}"`),
    }));
    const complete = (step: (typeof steps)[number]) =>
      Prisma.sql`coalesce(p.${step.verified}, 0) >= ${step.required}::int`;
    const counts = steps.map((step, i) => {
      const count = (...conditions: Prisma.Sql[]) =>
        Prisma.sql`(count(*) FILTER (WHERE ${Prisma.join([...steps.slice(0, i).map(complete), ...conditions, Prisma.sql`true`], " AND ")}))::int`;
      const started = Prisma.sql`coalesce(p.${step.uploaded}, 0) > 0`;
      return Prisma.sql`${step.id}::text, json_build_object(
        'students', ${count()}, 'completed', ${count(started, complete(step))},
        'partial', ${count(started, Prisma.sql`NOT ${complete(step)}`)}, 'notUploaded', ${count(Prisma.sql`NOT ${started}`)})`;
    });
    const { id, name } = GROUPS[groupBy];
    return tx.$queryRaw<StepReportRow[]>`
      WITH "progress" AS (
        SELECT n."studentId", ${Prisma.join(
          steps.map(
            (step) =>
              Prisma.sql`count(*) FILTER (WHERE ${step.ofStep}) AS ${step.uploaded}, count(*) FILTER (WHERE ${step.ofStep} AND ${verified}) AS ${step.verified}`,
          ),
        )}
        FROM (${newestDocuments(organizationId, countedTypeIds(catalog))}) n GROUP BY n."studentId"
      )
      SELECT ${id} AS "id", ${name} AS "name", json_build_object(${Prisma.join(counts)}) AS "steps"
      ${STUDENT_FROM} LEFT JOIN "progress" p ON p."studentId" = s."id" ${documentStudentWhere(user, { branchIds })}
      GROUP BY ${id}, ${name} ORDER BY "name" NULLS LAST, "id"`;
  });

/** For each document type, how many active students have uploaded it, and what was decided about the newest file. */
export const documentReport = (
  user: DocumentUser,
  { branchIds }: { branchIds?: string[] | undefined },
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const catalog = await readCatalog(tx, organizationId);
    const types = catalog.types.filter(
      ({ code }) => code !== "ADMISSION_LETTER",
    );
    const where = documentStudentWhere(user, { branchIds });
    const [count] = await tx.$queryRaw<
      Array<{ students: number }>
    >`SELECT count(*)::int AS "students" ${STUDENT_FROM} ${where}`;
    const rows = await tx.$queryRaw<
      Array<{
        typeId: string;
        uploaded: number;
        verified: number;
        rejected: number;
      }>
    >`
      SELECT n."docTypeId" AS "typeId", count(*)::int AS "uploaded",
        (count(*) FILTER (WHERE ${inList(Prisma.sql`n."statusId"`, catalog.verifiedIds)}))::int AS "verified",
        (count(*) FILTER (WHERE ${inList(Prisma.sql`n."statusId"`, catalog.rejectedIds)}))::int AS "rejected"
      ${STUDENT_FROM} JOIN (${newestDocuments(
        organizationId,
        types.map(({ id }) => id),
      )}) n ON n."studentId" = s."id" ${where}
      GROUP BY n."docTypeId"`;
    const students = count?.students ?? 0;
    const byType = new Map(rows.map((row) => [row.typeId, row]));
    const stepOf = (code: string) =>
      DOCUMENT_STEPS.find(({ types: codes }) =>
        (codes as readonly string[]).includes(code),
      )?.label ?? null;
    const position = new Map(countedTypeIds(catalog).map((id, i) => [id, i]));
    return {
      students,
      // In the order of the steps, then the documents that belong to none.
      documents: [...types]
        .sort(
          (a, b) =>
            (position.get(a.id) ?? Infinity) -
              (position.get(b.id) ?? Infinity) || 0,
        )
        .map(({ id, code, label }) => {
          const {
            uploaded = 0,
            verified = 0,
            rejected = 0,
          } = byType.get(id) ?? {};
          return {
            typeId: id,
            name: label,
            step: stepOf(code),
            uploaded,
            verified,
            rejected,
            missing: students - uploaded,
          };
        }),
    };
  });

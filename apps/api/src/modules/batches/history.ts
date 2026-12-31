import { z } from "zod";
import { BATCH_ACTION_PERMISSIONS } from "@crm/shared";
import { tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { BATCH_VIEW } from "./access.js";

export const historyQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
type Page = z.infer<typeof historyQuerySchema>;

const studentChange = z.object({
  from: z.string().nullable(),
  to: z.string().nullable(),
});

/** Who created or changed the batch, set Who Manage, and added or removed students, newest first. */
export const batchHistory = (
  organizationId: string,
  batchId: string,
  { page, pageSize }: Page,
) =>
  tenantTransaction(organizationId, async (tx) => {
    if (
      !(await tx.batch.findFirst({
        where: { id: batchId, organizationId },
        select: { id: true },
      }))
    )
      throw new ApiError(
        404,
        "NOT_FOUND",
        "Batch not found. It may have been deleted.",
      );
    const where = {
      organizationId,
      OR: [
        { recordType: "Batch", recordId: batchId },
        {
          action: {
            in: [
              "student.batch_assigned",
              "student.batch_changed",
              "student.batch_removed",
              "student.luggage_added",
            ],
          },
          OR: [
            { metadata: { path: ["from"], equals: batchId } },
            { metadata: { path: ["to"], equals: batchId } },
          ],
        },
      ],
    };
    const total = await tx.auditLog.count({ where });
    const rows = await tx.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        action: true,
        recordType: true,
        recordId: true,
        metadata: true,
        createdAt: true,
        actor: { select: { name: true } },
      },
    });
    const studentIds = rows.flatMap(({ recordType, recordId }) =>
      recordType === "Student" && recordId ? [recordId] : [],
    );
    const students = new Map(
      (
        await tx.student.findMany({
          where: { organizationId, id: { in: studentIds } },
          select: { id: true, fullName: true, registrationId: true },
        })
      ).map((student) => [student.id, student]),
    );
    return {
      total,
      rows: rows.map(
        ({ id, action, recordType, recordId, metadata, createdAt, actor }) => {
          const entry = { id, createdAt, actor: actor?.name ?? null };
          if (recordType !== "Student")
            return { ...entry, action, details: metadata };
          const student = students.get(recordId ?? "");
          const details = {
            student: student
              ? `${student.fullName} (${student.registrationId})`
              : null,
          };
          if (action === "student.luggage_added")
            return { ...entry, action: "batch.luggage_added", details };
          const moved = studentChange.safeParse(metadata);
          // Seen from this batch: a move out of it is a removal, and a move into it is an addition.
          return {
            ...entry,
            action:
              moved.success && moved.data.to === batchId
                ? "batch.student_added"
                : "batch.student_removed",
            details,
          };
        },
      ),
    };
  });

const overrides = z.array(
  z.object({ permissionId: z.string(), effect: z.string() }),
);
const permissionChange = z.object({ oldValue: overrides, newValue: overrides });
const BATCH_PERMISSIONS: readonly string[] = [
  BATCH_VIEW,
  ...BATCH_ACTION_PERMISSIONS,
];
const SCANNED = 1000;

/** The batch part of the employee permission history. Each saved change also lists permissions of other modules. */
export const batchPermissionChanges = (metadata: unknown) => {
  const parsed = permissionChange.safeParse(metadata);
  if (!parsed.success) return [];
  const effects = (list: z.infer<typeof overrides>) =>
    new Map(list.map(({ permissionId, effect }) => [permissionId, effect]));
  const before = effects(parsed.data.oldValue),
    after = effects(parsed.data.newValue);
  return BATCH_PERMISSIONS.map((permission) => ({
    permission,
    from: before.get(permission) ?? null,
    to: after.get(permission) ?? null,
  })).filter(({ from, to }) => from !== to);
};

export const permissionHistory = (
  organizationId: string,
  { page, pageSize }: Page,
) =>
  tenantTransaction(organizationId, async (tx) => {
    // Only the newest entries are searched, because the audit log also records changes to other permissions.
    const entries = await tx.auditLog.findMany({
      where: { organizationId, action: "USER_PERMISSIONS_CHANGED" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: SCANNED,
      select: {
        id: true,
        recordId: true,
        metadata: true,
        createdAt: true,
        actor: { select: { name: true } },
      },
    });
    const changed = entries
      .map(({ metadata, ...entry }) => ({
        ...entry,
        changes: batchPermissionChanges(metadata),
      }))
      .filter(({ changes }) => changes.length);
    const rows = changed.slice((page - 1) * pageSize, page * pageSize);
    const employees = new Map(
      (
        await tx.user.findMany({
          where: {
            organizationId,
            id: {
              in: rows.flatMap(({ recordId }) => (recordId ? [recordId] : [])),
            },
          },
          select: { id: true, name: true },
        })
      ).map(({ id, name }) => [id, name]),
    );
    return {
      total: changed.length,
      rows: rows.map(({ id, recordId, createdAt, actor, changes }) => ({
        id,
        createdAt,
        actor: actor?.name ?? null,
        employee: employees.get(recordId ?? "") ?? null,
        changes,
      })),
    };
  });

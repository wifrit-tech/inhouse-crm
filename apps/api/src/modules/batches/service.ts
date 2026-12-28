import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";

export const batchCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    destination: z.string().trim().min(1).max(120),
    departureDate: z.string().date(),
    capacity: z.number().int().min(1).max(1000),
  })
  .strict();
export const studentBatchSchema = z.object({ batchId: z.string().trim().min(1).max(128).nullable() }).strict();

const batchSelect = {
  id: true,
  name: true,
  destination: true,
  departureDate: true,
  capacity: true,
  _count: { select: { students: { where: { cancelledAt: null } } } },
} as const;
const toBatch = ({ _count, ...batch }: Prisma.BatchGetPayload<{ select: typeof batchSelect }>) => ({
  ...batch,
  studentCount: _count.students,
});

export const listBatches = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => (await tx.batch.findMany({
    where: { organizationId },
    orderBy: [{ departureDate: "desc" }, { name: "asc" }],
    select: batchSelect,
  })).map(toBatch));

export const createBatch = (organizationId: string, actorUserId: string, input: z.infer<typeof batchCreateSchema>) =>
  tenantTransaction(organizationId, async (tx) => {
    const existing = await tx.batch.findFirst({
      where: { organizationId, name: { equals: input.name, mode: "insensitive" } },
      select: { id: true },
    });
    if (existing) throw new ApiError(409, "BATCH_EXISTS", "A batch with this name already exists. Choose another name.");
    const batch = await tx.batch.create({
      data: { ...input, organizationId, departureDate: new Date(input.departureDate) },
      select: batchSelect,
    });
    await tx.auditLog.create({
      data: { organizationId, actorUserId, action: "batch.created", recordType: "Batch", recordId: batch.id, metadata: { name: batch.name, capacity: batch.capacity } },
    });
    return toBatch(batch);
  }).catch((error: unknown) => {
    // Two admins saved the same name at the same moment.
    if ((error as { code?: string }).code === "P2002")
      throw new ApiError(409, "BATCH_EXISTS", "A batch with this name already exists. Choose another name.");
    throw error;
  });

const departure = (date: Date) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(date);

/** Puts a student in a batch, moves them to another one, or with null removes them. Earlier links are kept as cancelled. */
export const setStudentBatch = (input: { organizationId: string; actorUserId: string; studentId: string; batchId: string | null }) =>
  tenantTransaction(input.organizationId, async (tx) => {
    const { organizationId, actorUserId, studentId, batchId } = input;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`student-batch:${organizationId}:${studentId}`}, 0))`;
    const student = await tx.student.findFirst({
      where: { id: studentId, organizationId, cancelledAt: null, payments: { some: { stage: "REGISTRATION", status: "VERIFIED" } } },
      select: {
        userId: true,
        batchLinks: { where: { cancelledAt: null }, orderBy: { createdAt: "desc" }, take: 1, select: { batchId: true, batch: { select: { name: true } } } },
      },
    });
    if (!student)
      throw new ApiError(404, "NOT_FOUND", "This student is not available. They need an active registration and a verified payment.");
    const current = student.batchLinks[0];
    if ((current?.batchId ?? null) === batchId) return { studentId, batchId };

    let batch: { name: string; destination: string; departureDate: Date } | null = null;
    if (batchId) {
      // Locking the batch stops two assignments from taking its last place.
      await tx.$executeRaw`SELECT 1 FROM "Batch" WHERE "id" = ${batchId} AND "organizationId" = ${organizationId} FOR UPDATE`;
      const target = await tx.batch.findFirst({ where: { id: batchId, organizationId }, select: batchSelect });
      if (!target) throw new ApiError(404, "NOT_FOUND", "Batch not found. Choose another one.");
      if (target._count.students >= target.capacity)
        throw new ApiError(409, "BATCH_FULL", "This batch is full. Choose another batch.");
      batch = target;
    }
    await tx.batchStudent.updateMany({
      where: { organizationId, studentId, cancelledAt: null },
      data: { cancelledAt: new Date(), cancelledById: actorUserId, cancelReason: batchId ? "Moved to another batch" : "Removed from the batch" },
    });
    if (batchId) {
      // A student who returns to an earlier batch reuses that link, because each pair is stored once.
      const returned = await tx.batchStudent.updateMany({
        where: { organizationId, studentId, batchId },
        data: { cancelledAt: null, cancelledById: null, cancelReason: null },
      });
      if (!returned.count) await tx.batchStudent.create({ data: { organizationId, studentId, batchId } });
    }
    const change = !batchId ? "REMOVED" : current ? "CHANGED" : "ASSIGNED";
    await tx.auditLog.create({
      data: { organizationId, actorUserId, action: `student.batch_${change.toLowerCase()}`, recordType: "Student", recordId: studentId, metadata: { from: current?.batchId ?? null, to: batchId } },
    });
    if (student.userId) {
      const message = batch
        ? `You are in batch ${batch.name} for ${batch.destination}, departing ${departure(batch.departureDate)}.`
        : `You are no longer in batch ${current!.batch.name}.`;
      await tx.notification.create({
        data: { organizationId, userId: student.userId, type: "student.batch_updated", payload: { studentId, status: change, message } },
      });
    }
    return { studentId, batchId };
  });

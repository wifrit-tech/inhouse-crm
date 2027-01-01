import { z } from "zod";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { batchBlockReason, visaCountdown } from "../admissions/visa-validity.js";
import { optionSelect, ruleCode } from "../dropdowns/options.js";

type Tx = PrismaClient;

const recordId = z.string().trim().min(1).max(128);
/** Left out means unchanged; an empty value clears it. */
const optionalText = z
  .string()
  .trim()
  .max(120)
  .nullish()
  .transform((value) => (value === undefined ? undefined : value || null));
export const batchCreateSchema = z
  .object({
    batchNo: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(120),
    collegeId: recordId,
    departureDate: z.string().date(),
    flyStatus: z.enum(["FLY", "NOT_FLY"]).default("NOT_FLY"),
    managedById: recordId.nullable().optional(),
    destination: optionalText,
    capacity: z.number().int().min(1).max(1000).nullable().optional(),
  })
  .strict();
export const batchUpdateSchema = batchCreateSchema.extend({
  flyStatus: z.enum(["FLY", "NOT_FLY"]),
});
export const studentBatchSchema = z
  .object({ batchId: recordId.nullable() })
  .strict();
export const batchStudentsSchema = z
  .object({ studentIds: z.array(recordId).min(1).max(100) })
  .strict();

/** Students with a cancelled registration keep their link but do not take a place. */
const ACTIVE_LINK = {
  cancelledAt: null,
  student: { cancelledAt: null },
} as const;
const batchSelect = {
  id: true,
  batchNo: true,
  name: true,
  collegeId: true,
  managedById: true,
  flyStatus: true,
  destination: true,
  departureDate: true,
  capacity: true,
  college: { select: { name: true } },
  managedBy: { select: { name: true } },
  _count: { select: { students: { where: ACTIVE_LINK } } },
} as const;
type BatchDetail = Prisma.BatchGetPayload<{ select: typeof batchSelect }>;
const toBatch = ({ _count, college, managedBy, ...batch }: BatchDetail) => ({
  ...batch,
  college: college?.name ?? null,
  managedBy: managedBy?.name ?? null,
  studentCount: _count.students,
});
export const batchLabel = (batch: { batchNo: string | null; name: string }) =>
  batch.batchNo ? `${batch.batchNo} - ${batch.name}` : batch.name;

/** Locking the batch stops two people from taking its last place, or changing it while students are added. */
const lockBatch = async (tx: Tx, organizationId: string, batchId: string) => {
  await tx.$executeRaw`SELECT 1 FROM "Batch" WHERE "id" = ${batchId} AND "organizationId" = ${organizationId} FOR UPDATE`;
  const batch = await tx.batch.findFirst({
    where: { id: batchId, organizationId },
    select: batchSelect,
  });
  if (!batch)
    throw new ApiError(
      404,
      "NOT_FOUND",
      "Batch not found. It may have been deleted. Refresh the list and try again.",
    );
  return batch;
};

const assertUnique = async (
  tx: Tx,
  organizationId: string,
  input: { batchNo: string; name: string },
  exceptId?: string,
) => {
  const existing = await tx.batch.findFirst({
    where: {
      organizationId,
      ...(exceptId ? { id: { not: exceptId } } : {}),
      OR: [
        { batchNo: { equals: input.batchNo, mode: "insensitive" } },
        { name: { equals: input.name, mode: "insensitive" } },
      ],
    },
    select: { batchNo: true },
  });
  if (!existing) return;
  throw existing.batchNo?.toLowerCase() === input.batchNo.toLowerCase()
    ? new ApiError(
        409,
        "BATCH_NO_EXISTS",
        "This Batch No is already used. Enter another one.",
      )
    : new ApiError(
        409,
        "BATCH_EXISTS",
        "A batch with this name already exists. Choose another name.",
      );
};

const assertCollege = async (
  tx: Tx,
  organizationId: string,
  collegeId: string,
) => {
  if (
    !(await tx.college.findFirst({
      where: { id: collegeId, organizationId, isActive: true },
      select: { id: true },
    }))
  )
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Choose an active college from the list.",
    );
};

const findManager = async (
  tx: Tx,
  organizationId: string,
  managedById: string,
) => {
  const manager = await tx.user.findFirst({
    where: {
      id: managedById,
      organizationId,
      status: "ACTIVE",
      role: { not: "STUDENT" },
      studentProfile: { is: null },
    },
    select: { name: true },
  });
  if (!manager)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Choose an active employee for Who Manage.",
    );
  return manager;
};

const onlyAdminSetsManager = () =>
  new ApiError(
    403,
    "FORBIDDEN",
    "Only an Organization Admin can set or change Who Manage.",
  );

/** Two people saved the same Batch No or name at the same moment. */
const duplicateAsConflict = (error: unknown): never => {
  if ((error as { code?: string }).code === "P2002")
    throw new ApiError(
      409,
      "BATCH_EXISTS",
      "This Batch No or name was just used by someone else. Choose another one.",
    );
  throw error;
};

interface Actor {
  organizationId: string;
  userId: string;
  isAdmin: boolean;
}

const recordManagerChange = (
  tx: Tx,
  actor: Actor,
  batchId: string,
  from: string | null,
  to: string | null,
) =>
  tx.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: "batch.manager_changed",
      recordType: "Batch",
      recordId: batchId,
      metadata: { from, to },
    },
  });

export const createBatch = (
  actor: Actor,
  input: z.infer<typeof batchCreateSchema>,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    if (input.managedById && !actor.isAdmin) throw onlyAdminSetsManager();
    await assertUnique(tx, organizationId, input);
    await assertCollege(tx, organizationId, input.collegeId);
    const manager = input.managedById
      ? await findManager(tx, organizationId, input.managedById)
      : null;
    const batch = await tx.batch.create({
      data: {
        ...input,
        organizationId,
        departureDate: new Date(input.departureDate),
      },
      select: batchSelect,
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: actor.userId,
        action: "batch.created",
        recordType: "Batch",
        recordId: batch.id,
        metadata: {
          batchNo: batch.batchNo,
          name: batch.name,
          collegeId: batch.collegeId,
          capacity: batch.capacity,
        },
      },
    });
    if (manager)
      await recordManagerChange(tx, actor, batch.id, null, manager.name);
    return toBatch(batch);
  }).catch(duplicateAsConflict);

export const updateBatch = (
  actor: Actor,
  batchId: string,
  input: z.infer<typeof batchUpdateSchema>,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const current = await lockBatch(tx, organizationId, batchId);
    const managerChanges =
      input.managedById !== undefined &&
      input.managedById !== current.managedById;
    if (managerChanges && !actor.isAdmin) throw onlyAdminSetsManager();
    await assertUnique(tx, organizationId, input, batchId);
    if (input.collegeId !== current.collegeId) {
      await assertCollege(tx, organizationId, input.collegeId);
      const mismatched = await tx.batchStudent.count({
        where: {
          organizationId,
          batchId,
          ...ACTIVE_LINK,
          student: {
            cancelledAt: null,
            applications: {
              none: { collegeId: input.collegeId, withdrawnAt: null },
            },
          },
        },
      });
      if (mismatched)
        throw new ApiError(
          409,
          "BATCH_HAS_STUDENTS",
          "Some students in this batch have no application to that college. Remove them from the batch first.",
        );
    }
    if (
      typeof input.capacity === "number" &&
      input.capacity < current._count.students
    )
      throw new ApiError(
        409,
        "BATCH_FULL",
        `This batch already has ${current._count.students} students. Enter that number or more as the capacity.`,
      );
    const manager =
      managerChanges && input.managedById
        ? await findManager(tx, organizationId, input.managedById)
        : null;

    const batch = await tx.batch.update({
      where: { id: batchId, organizationId },
      data: { ...input, departureDate: new Date(input.departureDate) },
      select: batchSelect,
    });
    const before = toBatch(current),
      after = toBatch(batch);
    const shown = (value: unknown) =>
      value instanceof Date
        ? value.toISOString().slice(0, 10)
        : (value as string | number | null);
    const changes = (
      [
        "batchNo",
        "name",
        "college",
        "departureDate",
        "flyStatus",
        "destination",
        "capacity",
      ] as const
    )
      .map((field) => ({
        field,
        from: shown(before[field]),
        to: shown(after[field]),
      }))
      .filter(({ from, to }) => from !== to);
    if (changes.length)
      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: actor.userId,
          action: "batch.updated",
          recordType: "Batch",
          recordId: batchId,
          metadata: { changes },
        },
      });
    if (managerChanges)
      await recordManagerChange(
        tx,
        actor,
        batchId,
        before.managedBy,
        manager?.name ?? null,
      );
    return after;
  }).catch(duplicateAsConflict);

export const deleteBatch = (actor: Actor, batchId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const batch = await lockBatch(tx, organizationId, batchId);
    if (batch._count.students)
      throw new ApiError(
        409,
        "BATCH_HAS_STUDENTS",
        "This batch still has students. Remove them first, then delete the batch.",
      );
    if (await tx.documentMovement.count({ where: { organizationId, batchId } }))
      throw new ApiError(
        409,
        "BATCH_IN_USE",
        "This batch has document movement records, so it cannot be deleted.",
      );
    // Only cancelled links are left. They are copied to the audit log before they go with the batch.
    const links = await tx.batchStudent.findMany({
      where: { organizationId, batchId },
      select: {
        studentId: true,
        assignedAt: true,
        cancelledAt: true,
        cancelReason: true,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: actor.userId,
        action: "batch.deleted",
        recordType: "Batch",
        recordId: batchId,
        metadata: JSON.parse(
          JSON.stringify({ batch: toBatch(batch), earlierStudents: links }),
        ) as Prisma.InputJsonValue,
      },
    });
    await tx.batchStudent.deleteMany({ where: { organizationId, batchId } });
    await tx.batch.delete({ where: { id: batchId, organizationId } });
    return { id: batchId };
  });

const departure = (date: Date) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);

/** One change at a time per student. Locks are always taken in the same order, before the batch is locked. */
export const lockStudents = (
  tx: Tx,
  organizationId: string,
  studentIds: readonly string[],
) =>
  tx.$executeRaw`
    SELECT pg_advisory_xact_lock(k."key") FROM (
      SELECT hashtextextended('student-batch:' || ${organizationId}::text || ':' || ids."id", 0) AS "key"
      FROM unnest(${[...studentIds]}::text[]) AS ids("id") ORDER BY 1
    ) k`;

const findStudents = (
  tx: Tx,
  organizationId: string,
  studentIds: readonly string[],
) =>
  tx.student.findMany({
    where: {
      id: { in: [...studentIds] },
      organizationId,
      cancelledAt: null,
      registrationCompletedAt: { not: null },
    },
    select: {
      id: true,
      userId: true,
      fullName: true,
      departureAt: true,
      ticketStatus: { select: optionSelect },
      applications: {
        where: { withdrawnAt: null },
        select: {
          collegeId: true,
          visaReceivedOn: true,
          visaStatus: { select: optionSelect },
        },
      },
      batchLinks: {
        where: { cancelledAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          batchId: true,
          batch: {
            select: {
              batchNo: true,
              name: true,
              flyStatus: true,
              departureDate: true,
            },
          },
        },
      },
    },
  });
type StudentForBatch = Awaited<ReturnType<typeof findStudents>>[number];

/** Nobody joins a batch they can no longer fly with. The visa is the one of the batch's own college. */
const assertVisaAllows = (
  batch: BatchDetail,
  students: readonly StudentForBatch[],
) => {
  const reasons = students.flatMap(
    ({ fullName, applications, ticketStatus, departureAt, batchLinks }) => {
      const application = applications.find(
        ({ collegeId }) => collegeId === batch.collegeId,
      );
      const current = batchLinks[0]?.batch;
      const visa = visaCountdown({
        visaReceived: ruleCode(application?.visaStatus) === "RECEIVED",
        visaReceivedOn: application?.visaReceivedOn ?? null,
        ticketBooked: ruleCode(ticketStatus) === "BOOKED",
        departureAt,
        batchFlew: current?.flyStatus === "FLY",
        batchDate: current?.departureDate ?? null,
      });
      const reason = batchBlockReason(visa, batch.departureDate);
      return reason ? [`${fullName}: ${reason}`] : [];
    },
  );
  if (reasons.length)
    throw new ApiError(409, "VISA_FLY_LIMIT", reasons.join(" "));
};

/** Moves the students into the locked batch. Earlier links are kept as cancelled, and a returning student reuses theirs. */
const placeStudents = async (
  tx: Tx,
  actor: { organizationId: string; userId: string },
  batch: BatchDetail,
  students: readonly StudentForBatch[],
) => {
  const { organizationId } = actor;
  if (!batch.collegeId)
    throw new ApiError(
      409,
      "BATCH_COLLEGE_MISSING",
      "This batch has no college yet. Edit the batch and choose its college first.",
    );
  const wrongCollege = students.filter(
    ({ applications }) =>
      !applications.some(({ collegeId }) => collegeId === batch.collegeId),
  );
  if (wrongCollege.length)
    throw new ApiError(
      409,
      "COLLEGE_MISMATCH",
      `${wrongCollege.map(({ fullName }) => fullName).join(", ")}: no active application to ${batch.college?.name ?? "this batch's college"}. Choose a batch of the student's college.`,
    );
  assertVisaAllows(batch, students);
  const left =
    batch.capacity === null ? Infinity : batch.capacity - batch._count.students;
  if (students.length > left)
    throw new ApiError(
      409,
      "BATCH_FULL",
      left <= 0
        ? "This batch is full. Choose another batch."
        : `Only ${left} more ${left === 1 ? "student fits" : "students fit"} in this batch. Select fewer students.`,
    );

  const studentIds = students.map(({ id }) => id);
  const assignedAt = new Date();
  await tx.batchStudent.updateMany({
    where: { organizationId, studentId: { in: studentIds }, cancelledAt: null },
    data: {
      cancelledAt: assignedAt,
      cancelledById: actor.userId,
      cancelReason: "Moved to another batch",
    },
  });
  const returning = new Set(
    (
      await tx.batchStudent.findMany({
        where: {
          organizationId,
          batchId: batch.id,
          studentId: { in: studentIds },
        },
        select: { studentId: true },
      })
    ).map(({ studentId }) => studentId),
  );
  if (returning.size)
    await tx.batchStudent.updateMany({
      where: {
        organizationId,
        batchId: batch.id,
        studentId: { in: [...returning] },
      },
      data: {
        assignedAt,
        cancelledAt: null,
        cancelledById: null,
        cancelReason: null,
        luggageAddedAt: null,
        luggageAddedById: null,
      },
    });
  const added = studentIds.filter((id) => !returning.has(id));
  if (added.length)
    await tx.batchStudent.createMany({
      data: added.map((studentId) => ({
        organizationId,
        studentId,
        batchId: batch.id,
        assignedAt,
      })),
    });
  await recordStudentChange(
    tx,
    actor,
    students,
    batch,
    `You are in batch ${batchLabel(batch)} for ${batch.destination ?? batch.college?.name}, departing ${departure(batch.departureDate)}.`,
  );
};

const recordStudentChange = async (
  tx: Tx,
  actor: { organizationId: string; userId: string },
  students: ReadonlyArray<{
    id: string;
    userId: string | null;
    batchLinks: Array<{
      batchId: string;
      batch: { batchNo: string | null; name: string };
    }>;
  }>,
  to: BatchDetail | null,
  message?: string,
) => {
  const { organizationId } = actor;
  const change = (from: unknown) =>
    !to ? "REMOVED" : from ? "CHANGED" : "ASSIGNED";
  await tx.auditLog.createMany({
    data: students.map(({ id, batchLinks: [from] }) => ({
      organizationId,
      actorUserId: actor.userId,
      action: `student.batch_${change(from).toLowerCase()}`,
      recordType: "Student",
      recordId: id,
      metadata: { from: from?.batchId ?? null, to: to?.id ?? null },
    })),
  });
  const notifications = students.flatMap(
    ({ id, userId, batchLinks: [from] }) =>
      userId
        ? [
            {
              organizationId,
              userId,
              type: "student.batch_updated",
              payload: {
                studentId: id,
                status: change(from),
                message:
                  message ??
                  `You are no longer in batch ${batchLabel(from!.batch)}.`,
              },
            },
          ]
        : [],
  );
  if (notifications.length)
    await tx.notification.createMany({ data: notifications });
};

/** Add Students and Batch Apply. Nobody is moved between batches here, and either all students are added or none. */
export const addStudents = (
  actor: Actor,
  batchId: string,
  input: readonly string[],
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const studentIds = [...new Set(input)];
    await lockStudents(tx, actor.organizationId, studentIds);
    const batch = await lockBatch(tx, actor.organizationId, batchId);
    const students = await findStudents(tx, actor.organizationId, studentIds);
    if (students.length !== studentIds.length)
      throw new ApiError(
        409,
        "STUDENT_NOT_ELIGIBLE",
        "Some students are no longer available. They need an active registration and a verified payment. Refresh the list and try again.",
      );
    const taken = students.filter(({ batchLinks }) => batchLinks.length);
    if (taken.length)
      throw new ApiError(
        409,
        "ALREADY_IN_BATCH",
        `${taken.map(({ fullName }) => fullName).join(", ")}: already in a batch. Remove them from it first.`,
      );
    await placeStudents(tx, actor, batch, students);
    return { batchId, count: students.length };
  });

/** Takes students out of this batch only. The student records are never touched. */
export const removeStudents = (
  actor: Actor,
  batchId: string,
  input: readonly string[],
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const studentIds = [...new Set(input)];
    await lockStudents(tx, organizationId, studentIds);
    const batch = await lockBatch(tx, organizationId, batchId);
    // Payment is not checked here, so a student can always be taken out.
    const students = await tx.student.findMany({
      where: {
        id: { in: studentIds },
        organizationId,
        batchLinks: { some: { batchId, cancelledAt: null } },
      },
      select: { id: true, userId: true, fullName: true },
    });
    if (students.length !== studentIds.length)
      throw new ApiError(
        409,
        "NOT_IN_BATCH",
        "Some students are no longer in this batch. Refresh the list and try again.",
      );
    await tx.batchStudent.updateMany({
      where: {
        organizationId,
        batchId,
        studentId: { in: studentIds },
        cancelledAt: null,
      },
      data: {
        cancelledAt: new Date(),
        cancelledById: actor.userId,
        cancelReason: "Removed from the batch",
      },
    });
    const links = [
      { batchId, batch: { batchNo: batch.batchNo, name: batch.name } },
    ];
    await recordStudentChange(
      tx,
      actor,
      students.map((student) => ({
        ...student,
        batchLinks: links,
      })),
      null,
    );
    return { batchId, count: students.length };
  });

/** The application drawer: puts one student in a batch, moves them to another one, or with null removes them. */
export const setStudentBatch = (input: {
  organizationId: string;
  actorUserId: string;
  studentId: string;
  batchId: string | null;
}) =>
  tenantTransaction(input.organizationId, async (tx) => {
    const { organizationId, actorUserId, studentId, batchId } = input;
    const actor = { organizationId, userId: actorUserId };
    await lockStudents(tx, organizationId, [studentId]);
    const [student] = await findStudents(tx, organizationId, [studentId]);
    if (!student)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "This student is not available. They need an active registration and a verified payment.",
      );
    if ((student.batchLinks[0]?.batchId ?? null) === batchId)
      return { studentId, batchId };
    if (batchId) {
      await placeStudents(
        tx,
        actor,
        await lockBatch(tx, organizationId, batchId),
        [student],
      );
    } else {
      await tx.batchStudent.updateMany({
        where: { organizationId, studentId, cancelledAt: null },
        data: {
          cancelledAt: new Date(),
          cancelledById: actorUserId,
          cancelReason: "Removed from the batch",
        },
      });
      await recordStudentChange(tx, actor, [student], null);
    }
    return { studentId, batchId };
  });

export const batchFileKindSchema = z.enum(["invitation", "visa", "ticket"]);

/** Only for a student who is in a batch now, and only the application to that batch's college. */
export const findBatchStudentFile = (
  organizationId: string,
  studentId: string,
  kind: z.infer<typeof batchFileKindSchema>,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const link = await tx.batchStudent.findFirst({
      where: { organizationId, studentId, ...ACTIVE_LINK },
      select: {
        batch: { select: { collegeId: true } },
        student: { select: { ticketFileKey: true } },
      },
    });
    if (!link) return null;
    if (kind === "ticket") return link.student.ticketFileKey;
    if (!link.batch.collegeId) return null;
    const application = await tx.collegeApplication.findFirst({
      where: {
        organizationId,
        studentId,
        collegeId: link.batch.collegeId,
        withdrawnAt: null,
      },
      select: { invitationFileKey: true, visaFileKey: true },
    });
    return (
      (kind === "invitation"
        ? application?.invitationFileKey
        : application?.visaFileKey) ?? null
    );
  });

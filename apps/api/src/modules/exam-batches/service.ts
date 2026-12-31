import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { sendAuthEmail } from "../../lib/email.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { countEligible } from "./list.js";
import { EXAM_LABELS, examDate, examMessage, examTime, sendBlock, whatsappNumber, type ExamDetails, type ExamType } from "./message.js";

type Tx = PrismaClient;
interface Actor { organizationId: string; userId: string }

const id = z.string().trim().min(1).max(128);
const ids = (max: number) => z.array(id).min(1).max(max).transform((items) => [...new Set(items)]);
const details = {
  name: z.string().trim().min(1).max(120),
  type: z.enum(["WRITTEN", "INTERVIEW"]),
  examAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  // Only https, so that a student never gets a link that runs code or is not encrypted.
  meetingUrl: z.string().trim().max(500).url().regex(/^https:\/\/\S+$/i).nullable().optional(),
  instructions: z.string().trim().max(1000).nullable().optional(),
};
export const createSchema = z.object({ ...details, applicationIds: ids(100) }).strict();
/** The type stays as it is, because it decided which students could join. */
export const updateSchema = z.object({ name: details.name, examAt: details.examAt, meetingUrl: details.meetingUrl, instructions: details.instructions }).strict();
export const studentsSchema = z.object({ applicationIds: ids(100) }).strict();
export const moveSchema = z.object({ toBatchId: id }).strict();
/** Few at a time, so that a slow mail server cannot hold one request open for minutes. */
export const membersSchema = z.object({ memberIds: ids(10) }).strict();
export const resultSchema = z.object({ result: z.enum(["PENDING", "PASSED", "FAILED"]) }).strict();

const notFound = () => new ApiError(404, "NOT_FOUND", "This exam batch or student was not found. Refresh the page.");
const audit = (tx: Tx, actor: Actor, action: string, recordId: string, metadata: Record<string, string | number> = {}) =>
  tx.auditLog.create({ data: { organizationId: actor.organizationId, actorUserId: actor.userId, action, recordType: "ExamBatch", recordId, metadata } });

/** Changes to one batch wait for each other here. */
const lockBatch = async (tx: Tx, organizationId: string, batchId: string) => {
  await tx.$queryRaw`SELECT "id" FROM "ExamBatch" WHERE "id" = ${batchId} AND "organizationId" = ${organizationId} FOR UPDATE`;
  const batch = await tx.examBatch.findFirst({ where: { id: batchId, organizationId } });
  if (!batch) throw notFound();
  return batch;
};

const examStatusId = async (tx: Tx, organizationId: string, code: string) => {
  const status = await tx.lookupValue.findFirst({ where: { organizationId, category: "college_application.exam_status", code }, select: { id: true } });
  if (!status) throw new ApiError(400, "VALIDATION_ERROR", `The exam status ${code} is missing. Add it in Org Hub, Lookups.`);
  return status.id;
};
/** The application has its own list of exam types. The two types used here are added to it when they are missing. */
const examTypeId = async (tx: Tx, organizationId: string, type: ExamType) => {
  const key = { organizationId, category: "college_application.exam_type", code: type };
  return (await tx.lookupValue.upsert({
    where: { organizationId_category_code: key }, update: {}, create: { ...key, label: EXAM_LABELS[type] }, select: { id: true },
  })).id;
};

/** Writes the student's update list and notifications. */
const tellStudents = async (tx: Tx, actor: Actor, applicationIds: string[], status: string, text: (college: string) => string) => {
  const { organizationId, userId } = actor;
  const applications = await tx.collegeApplication.findMany({
    where: { organizationId, id: { in: applicationIds } },
    select: { id: true, college: { select: { name: true } }, student: { select: { userId: true } } },
  });
  await tx.collegeApplicationHistory.createMany({
    data: applications.map(({ id: applicationId, college }) => ({
      organizationId, applicationId, changedById: userId, eventType: "EXAM_UPDATED", newValue: status, studentMessage: text(college.name),
    })),
  });
  await tx.notification.createMany({
    data: applications.flatMap(({ id: applicationId, college, student }) => student.userId
      ? [{ organizationId, userId: student.userId, type: "admission.exam_updated", payload: { applicationId, collegeName: college.name, message: text(college.name) } }]
      : []),
  });
};

/** Keeps the exam shown in the application, and to the student, the same as the batch. */
const schedule = async (tx: Tx, actor: Actor, batch: ExamDetails, applicationIds: string[], word: "scheduled" | "updated") => {
  if (!applicationIds.length) return;
  await tx.collegeApplication.updateMany({
    where: { organizationId: actor.organizationId, id: { in: applicationIds } },
    data: {
      examAt: batch.examAt,
      examTypeId: await examTypeId(tx, actor.organizationId, batch.type),
      examStatusId: await examStatusId(tx, actor.organizationId, "SCHEDULED"),
    },
  });
  await tellStudents(tx, actor, applicationIds, "SCHEDULED", (college) =>
    `Your ${EXAM_LABELS[batch.type]} for ${college} is ${word}: ${examDate(batch.examAt)} at ${examTime(batch.examAt)} (India time).${batch.meetingUrl ? ` Meeting link: ${batch.meetingUrl}` : ""}`);
};

/** After a result or a removal: an exam still to come counts first, then the last one. */
const refreshApplication = async (tx: Tx, organizationId: string, applicationId: string) => {
  const exams = await tx.examBatchStudent.findMany({
    where: { organizationId, applicationId }, orderBy: { examBatch: { examAt: "desc" } }, select: { result: true, examBatch: { select: { type: true, examAt: true } } },
  });
  const exam = exams.find(({ result }) => result === "PENDING") ?? exams[0];
  await tx.collegeApplication.updateMany({
    where: { organizationId, id: applicationId },
    data: {
      examAt: exam?.examBatch.examAt ?? null,
      examTypeId: exam ? await examTypeId(tx, organizationId, exam.examBatch.type) : null,
      examStatusId: await examStatusId(tx, organizationId, !exam ? "PENDING" : exam.result === "PENDING" ? "SCHEDULED" : exam.result),
    },
  });
};

const join = async (tx: Tx, actor: Actor, batch: ExamDetails & { id: string }, applicationIds: string[]) => {
  const { organizationId } = actor;
  // Two people adding the same student wait for each other here.
  await tx.$queryRaw`
    SELECT "id" FROM "CollegeApplication" WHERE "organizationId" = ${organizationId} AND "id" IN (${Prisma.join(applicationIds)}) ORDER BY "id" FOR UPDATE`;
  const already = await tx.examBatchStudent.count({ where: { organizationId, examBatchId: batch.id, applicationId: { in: applicationIds } } });
  if (already || (await countEligible(tx, organizationId, batch.type, applicationIds)) !== applicationIds.length)
    throw new ApiError(409, "EXAM_STUDENTS_CHANGED", "Some students can no longer join this exam. Select the students again.");
  await tx.examBatchStudent.createMany({ data: applicationIds.map((applicationId) => ({ organizationId, examBatchId: batch.id, applicationId })) });
  await schedule(tx, actor, batch, applicationIds, "scheduled");
};

export const createExamBatch = (actor: Actor, { applicationIds, ...input }: z.infer<typeof createSchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const batch = await tx.examBatch.create({
      data: { ...input, meetingUrl: input.meetingUrl || null, instructions: input.instructions || null, organizationId: actor.organizationId, createdById: actor.userId },
    });
    await join(tx, actor, batch, applicationIds);
    await audit(tx, actor, "exam_batch.created", batch.id, { type: batch.type, students: applicationIds.length });
    return { id: batch.id };
  });

export const updateExamBatch = (actor: Actor, batchId: string, input: z.infer<typeof updateSchema>) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const before = await lockBatch(tx, organizationId, batchId);
    const data = { name: input.name, examAt: input.examAt, meetingUrl: input.meetingUrl || null, instructions: input.instructions || null };
    const batch = await tx.examBatch.update({ where: { id: batchId, organizationId }, data });
    const moved = before.examAt.getTime() !== batch.examAt.getTime() || before.meetingUrl !== batch.meetingUrl;
    if (moved || before.name !== batch.name || before.instructions !== batch.instructions)
      await tx.examBatchStudent.updateMany({ where: { organizationId, examBatchId: batchId, result: "PENDING" }, data: { emailSentAt: null, whatsappOpenedAt: null } });
    if (moved) {
      const waiting = await tx.examBatchStudent.findMany({ where: { organizationId, examBatchId: batchId, result: "PENDING" }, select: { applicationId: true } });
      await schedule(tx, actor, batch, waiting.map(({ applicationId }) => applicationId), "updated");
    }
    await audit(tx, actor, "exam_batch.updated", batchId);
    return { id: batchId };
  });

export const deleteExamBatch = (actor: Actor, batchId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const batch = await lockBatch(tx, organizationId, batchId);
    if (await tx.examBatchStudent.count({ where: { organizationId, examBatchId: batchId } }))
      throw new ApiError(409, "EXAM_BATCH_HAS_STUDENTS", "Remove the students from this exam batch first.");
    await tx.examBatch.deleteMany({ where: { id: batchId, organizationId } });
    await audit(tx, actor, "exam_batch.deleted", batchId, { name: batch.name });
    return { id: batchId };
  });

export const addExamStudents = (actor: Actor, batchId: string, applicationIds: string[]) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    await join(tx, actor, await lockBatch(tx, actor.organizationId, batchId), applicationIds);
    await audit(tx, actor, "exam_batch.students_added", batchId, { students: applicationIds.length });
    return { count: applicationIds.length };
  });

const findMember = async (tx: Tx, organizationId: string, batchId: string, memberId: string) => {
  const member = await tx.examBatchStudent.findFirst({ where: { id: memberId, examBatchId: batchId, organizationId } });
  if (!member) throw notFound();
  return member;
};

export const removeExamStudent = (actor: Actor, batchId: string, memberId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const batch = await lockBatch(tx, organizationId, batchId);
    const { applicationId, result } = await findMember(tx, organizationId, batchId, memberId);
    if (result !== "PENDING") throw new ApiError(409, "EXAM_HAS_RESULT", "This student has a result. Set the result to Pending before you remove them.");
    await tx.examBatchStudent.deleteMany({ where: { id: memberId, organizationId } });
    await refreshApplication(tx, organizationId, applicationId);
    await tellStudents(tx, actor, [applicationId], "PENDING", (college) => `Your ${EXAM_LABELS[batch.type]} for ${college} on ${examDate(batch.examAt)} is cancelled. We will share a new date.`);
    await audit(tx, actor, "exam_batch.student_removed", batchId, { applicationId });
    return { id: memberId };
  });

/** Puts a student without a result into another batch, in one step. */
export const moveExamStudent = (actor: Actor, batchId: string, memberId: string, toBatchId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    if (batchId === toBatchId) throw new ApiError(400, "VALIDATION_ERROR", "Choose a different exam batch.");
    // Always in the same order, so that two moves in opposite directions cannot block each other.
    for (const key of [batchId, toBatchId].sort()) await lockBatch(tx, organizationId, key);
    const target = await lockBatch(tx, organizationId, toBatchId);
    const { applicationId, result } = await findMember(tx, organizationId, batchId, memberId);
    if (result !== "PENDING") throw new ApiError(409, "EXAM_HAS_RESULT", "This student has a result. Set the result to Pending before you change the batch.");
    await tx.examBatchStudent.deleteMany({ where: { id: memberId, organizationId } });
    await join(tx, actor, target, [applicationId]);
    const moved = await tx.examBatchStudent.findFirstOrThrow({ where: { organizationId, examBatchId: toBatchId, applicationId }, select: { id: true } });
    await audit(tx, actor, "exam_batch.student_moved", toBatchId, { applicationId, from: batchId });
    return moved;
  });

export const setExamResult = (actor: Actor, batchId: string, memberId: string, result: z.infer<typeof resultSchema>["result"]) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId } = actor;
    const batch = await lockBatch(tx, organizationId, batchId);
    const member = await findMember(tx, organizationId, batchId, memberId);
    if (member.result === result) return { id: memberId, result };
    if (member.result === "FAILED") {
      // The student may already have a new exam of the same type.
      const again = await tx.examBatchStudent.count({
        where: { organizationId, applicationId: member.applicationId, id: { not: memberId }, result: { not: "FAILED" }, examBatch: { type: batch.type } },
      });
      if (again) throw new ApiError(409, "EXAM_REPEATED", "This student is already in a newer exam of the same type. Set the result there.");
    }
    await tx.examBatchStudent.updateMany({ where: { id: memberId, organizationId }, data: { result } });
    await refreshApplication(tx, organizationId, member.applicationId);
    const text = { PASSED: "passed", FAILED: "failed", PENDING: "waiting for the result" }[result];
    await tellStudents(tx, actor, [member.applicationId], result === "PENDING" ? "SCHEDULED" : result, (college) => `${EXAM_LABELS[batch.type]} for ${college}: ${text}.`);
    await audit(tx, actor, "exam_batch.result_set", batchId, { applicationId: member.applicationId, result });
    return { id: memberId, result };
  });

const loadBatch = async (tx: Tx, organizationId: string, batchId: string) => {
  const batch = await tx.examBatch.findFirst({
    where: { id: batchId, organizationId },
    select: {
      id: true, name: true, type: true, examAt: true, meetingUrl: true, instructions: true, updatedAt: true,
      organization: { select: { name: true } },
      students: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true, applicationId: true, result: true, emailSentAt: true, whatsappOpenedAt: true,
          application: {
            select: {
              withdrawnAt: true,
              college: { select: { name: true } },
              student: { select: { fullName: true, registrationId: true, phone: true, email: true, cancelledAt: true, user: { select: { email: true } } } },
            },
          },
        },
      },
    },
  });
  if (!batch) throw notFound();
  const { organization, students, ...exam } = batch;
  return {
    exam,
    organization: organization.name,
    members: students.map(({ application: { student, college, withdrawnAt }, ...member }) => ({
      ...member,
      fullName: student.fullName,
      registrationId: student.registrationId,
      phone: student.phone,
      email: student.email || student.user?.email || null,
      college: college.name,
      active: !student.cancelledAt && !withdrawnAt,
    })),
  };
};

export const examBatchDetail = (organizationId: string, batchId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const { exam: { updatedAt: _, ...exam }, organization, members } = await loadBatch(tx, organizationId, batchId);
    const blocked = sendBlock(exam);
    return {
      ...exam,
      sendBlocked: blocked,
      groupMessage: blocked ? null : examMessage(exam, organization),
      students: members.map((member) => {
        const number = whatsappNumber(member.phone);
        return {
          ...member,
          whatsappUrl: blocked || !number || !member.active || member.result !== "PENDING"
            ? null
            : `https://wa.me/${number}?text=${encodeURIComponent(examMessage(exam, organization, member))}`,
        };
      }),
    };
  });

export const sendExamEmails = async (actor: Actor, batchId: string, memberIds: string[]) => {
  const { organizationId } = actor;
  const { exam, organization, members } = await tenantTransaction(organizationId, (tx) => loadBatch(tx, organizationId, batchId));
  const blocked = sendBlock(exam);
  if (blocked) throw new ApiError(409, "EXAM_NOT_READY", blocked);
  const chosen = members.filter((member) => memberIds.includes(member.id));
  if (chosen.length !== memberIds.length || chosen.some(({ active, result }) => !active || result !== "PENDING"))
    throw new ApiError(409, "EXAM_STUDENTS_CHANGED", "Some students have changed. Refresh the page and try again.");
  const withEmail = chosen.filter(({ email }) => email);
  // Sending happens outside the transaction, so a slow mail server does not hold the database.
  const outcomes = await Promise.allSettled(withEmail.map((member) =>
    sendAuthEmail(member.email!, `${EXAM_LABELS[exam.type]} on ${examDate(exam.examAt)}, ${examTime(exam.examAt)}`, examMessage(exam, organization, member))));
  const sent = withEmail.filter((_, index) => outcomes[index]!.status === "fulfilled").map(({ id: memberId }) => memberId);
  if (sent.length)
    await tenantTransaction(organizationId, async (tx) => {
      // When the exam changed while sending, the students still need the new details.
      await tx.examBatchStudent.updateMany({
        where: { organizationId, id: { in: sent }, examBatch: { updatedAt: exam.updatedAt } }, data: { emailSentAt: new Date() },
      });
      await audit(tx, actor, "exam_batch.email_sent", batchId, { students: sent.length });
    });
  return { sent: sent.length, failed: withEmail.length - sent.length, noEmail: chosen.length - withEmail.length };
};

/** WhatsApp opens on the user's own device. The API only knows that it was opened, not that the message was sent. */
export const markWhatsappOpened = (actor: Actor, batchId: string, memberIds: string[]) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { count } = await tx.examBatchStudent.updateMany({
      where: { organizationId: actor.organizationId, examBatchId: batchId, id: { in: memberIds }, result: "PENDING" }, data: { whatsappOpenedAt: new Date() },
    });
    if (!count) throw notFound();
    await audit(tx, actor, "exam_batch.whatsapp_opened", batchId, { students: count });
    return { count };
  });

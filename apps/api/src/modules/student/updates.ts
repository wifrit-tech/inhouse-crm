import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { requireStudent } from "./service.js";

type Tx = Prisma.TransactionClient;
export type UpdateType = "PAYMENT" | "APPLICATION" | "DOCUMENT" | "EXAM" | "INVITATION" | "VISA" | "BATCH" | "FLIGHT" | "GENERAL";
type StudentUpdate = { id: string; type: UpdateType; title: string; description: string; status: string | null; createdAt: Date };

const MAX_UPDATES = 100;
const newestFirst = { orderBy: { createdAt: "desc" as const }, take: MAX_UPDATES };

/** Only `studentMessage`, written for students, is read. Internal remarks are never selected. */
const applicationUpdates = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentUpdate[]> => {
  const events: Record<string, [UpdateType, string]> = {
    APPLICATION_CREATED: ["APPLICATION", "Application created"],
    APPLICATION_WITHDRAWN: ["APPLICATION", "Application withdrawn"],
    ADMISSION_LETTER_RECEIVED: ["APPLICATION", "Admission letter received"],
    EXAM_UPDATED: ["EXAM", "Exam or interview updated"],
    INVITATION_UPDATED: ["INVITATION", "Invitation status updated"],
    VISA_UPDATED: ["VISA", "Visa status updated"],
  };
  const rows = await tx.collegeApplicationHistory.findMany({
    where: { organizationId, studentMessage: { not: null }, application: { studentId } },
    ...newestFirst,
    select: { id: true, eventType: true, newValue: true, studentMessage: true, createdAt: true },
  });
  return rows.map((row) => {
    const [type, title] = events[row.eventType] ?? ["APPLICATION", "Application status updated"];
    return { id: `application-${row.id}`, type, title, description: row.studentMessage!, status: row.newValue, createdAt: row.createdAt };
  });
};

const postedUpdates = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentUpdate[]> => {
  const rows = await tx.studentUpdate.findMany({
    where: { organizationId, studentId, visibleToStudent: true },
    ...newestFirst,
    select: { id: true, title: true, message: true, createdAt: true, type: { select: { category: true, code: true } } },
  });
  return rows.map(({ id, title, message, createdAt, type }) => {
    const payment = type.category === "payment.verification_decision";
    return { id: `update-${id}`, type: payment ? "PAYMENT" : "GENERAL", title, description: message, status: payment ? type.code : null, createdAt };
  });
};

const paymentProofUpdates = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentUpdate[]> => {
  const rows = await tx.paymentProof.findMany({
    where: { organizationId, payment: { studentId } },
    orderBy: { uploadedAt: "desc" },
    take: MAX_UPDATES,
    select: { id: true, uploadedAt: true, payment: { select: { stage: true } } },
  });
  return rows.map((row) => ({
    id: `proof-${row.id}`,
    type: "PAYMENT",
    title: "Payment receipt submitted",
    description: `The Accounts team will check your ${row.payment.stage === "REGISTRATION" ? "registration" : "remaining"} fee receipt.`,
    status: "SUBMITTED",
    createdAt: row.uploadedAt,
  }));
};

const documentUpdates = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentUpdate[]> => {
  const rows = await tx.studentDocument.findMany({
    where: { organizationId, studentId },
    ...newestFirst,
    select: {
      id: true, fileKey: true, fileName: true, createdAt: true, reviewedAt: true, rejectReason: true,
      docType: { select: { code: true, label: true } }, status: { select: { code: true } }, uploadedBy: { select: { role: true } },
    },
  });
  const linkedLetters = new Set((await tx.collegeApplication.findMany({
    where: { organizationId, studentId, letterFileKey: { not: null } },
    select: { letterFileKey: true },
  })).map(({ letterFileKey }) => letterFileKey));
  const reviewTitles: Record<string, string> = { APPROVED: "approved", VERIFIED: "approved", REJECTED: "rejected", RE_UPLOAD_REQUIRED: "needs a new upload", UNDER_REVIEW: "is under review" };
  return rows.flatMap((row): StudentUpdate[] => {
    const role = row.uploadedBy?.role;
    // The application history already announces letters uploaded for a college.
    if (row.docType?.code === "ADMISSION_LETTER" && (role === "ADMISSION" || (row.fileKey && linkedLetters.has(row.fileKey)))) return [];
    const name = row.docType?.label ?? "Document";
    const byStudent = !role || role === "STUDENT";
    const uploaded: StudentUpdate = {
      id: `document-${row.id}`, type: "DOCUMENT", title: byStudent ? `${name} uploaded` : `${name} added for you`,
      description: row.fileName, status: byStudent ? "UPLOADED" : null, createdAt: row.createdAt,
    };
    const code = row.status?.code ?? "";
    if (!row.reviewedAt || !reviewTitles[code]) return [uploaded];
    const rejected = code === "REJECTED" || code === "RE_UPLOAD_REQUIRED";
    return [uploaded, {
      id: `document-${row.id}-review`, type: "DOCUMENT", title: `${name} ${reviewTitles[code]}`,
      description: rejected && row.rejectReason ? `Reason: ${row.rejectReason}` : row.fileName, status: code, createdAt: row.reviewedAt,
    }];
  });
};

/** Only these notification types are written for students. Any other type stays out until it is added here. */
const STUDENT_NOTIFICATIONS: Record<string, [UpdateType, string]> = {
  "payment.registration_rejected": ["PAYMENT", "Payment receipt rejected"],
  "consultancy.payment_added": ["PAYMENT", "Consultancy payment received"],
  "consultancy.cheque_received": ["PAYMENT", "Cheque received"],
  "consultancy.cheque_cleared": ["PAYMENT", "Cheque cleared"],
  "consultancy.cheque_bounced": ["PAYMENT", "Cheque bounced"],
  "consultancy.payment_reversed": ["PAYMENT", "Consultancy payment corrected"],
  "admission.invitation_file_uploaded": ["INVITATION", "Invitation letter available"],
  "admission.visa_file_uploaded": ["VISA", "Visa file available"],
  "admission.flight_ticket_updated": ["FLIGHT", "Flight details updated"],
  "admission.flight_ticket_uploaded": ["FLIGHT", "Flight ticket available"],
  "student.batch_updated": ["BATCH", "Batch updated"],
};
const messageSchema = z.object({ message: z.string(), status: z.string().optional() });

const notificationUpdates = async (tx: Tx, organizationId: string, userId: string): Promise<StudentUpdate[]> => {
  const rows = await tx.notification.findMany({
    where: { organizationId, userId, type: { in: Object.keys(STUDENT_NOTIFICATIONS) } },
    ...newestFirst,
    select: { id: true, type: true, payload: true, createdAt: true },
  });
  return rows.flatMap((row): StudentUpdate[] => {
    const payload = messageSchema.safeParse(row.payload);
    if (!payload.success) return [];
    const [type, title] = STUDENT_NOTIFICATIONS[row.type]!;
    const status = row.type === "payment.registration_rejected" ? "REJECTED" : payload.data.status ?? null;
    return [{ id: `notice-${row.id}`, type, title, description: payload.data.message, status, createdAt: row.createdAt }];
  });
};

export const listStudentUpdates = (organizationId: string, userId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const { id: studentId } = await requireStudent(tx, organizationId, userId);
    const { updatesSeenAt } = await tx.student.findFirstOrThrow({ where: { id: studentId, organizationId }, select: { updatesSeenAt: true } });
    const groups = await Promise.all([
      applicationUpdates(tx, organizationId, studentId),
      postedUpdates(tx, organizationId, studentId),
      paymentProofUpdates(tx, organizationId, studentId),
      documentUpdates(tx, organizationId, studentId),
      notificationUpdates(tx, organizationId, userId),
    ]);
    const updates = groups.flat()
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, MAX_UPDATES)
      .map((update) => ({ ...update, unread: !updatesSeenAt || update.createdAt > updatesSeenAt }));
    return { updates, unreadCount: updates.filter(({ unread }) => unread).length };
  });

export const updatesSeenSchema = z.object({ through: z.string().datetime() }).strict();

/** `through` is the newest update on the student's screen, so one that arrives meanwhile stays unread. */
export const markStudentUpdatesSeen = (organizationId: string, userId: string, through: Date) =>
  tenantTransaction(organizationId, async (tx) => {
    const { id } = await requireStudent(tx, organizationId, userId);
    const seenAt = new Date(Math.min(through.getTime(), Date.now()));
    await tx.student.updateMany({
      where: { id, organizationId, OR: [{ updatesSeenAt: null }, { updatesSeenAt: { lt: seenAt } }] },
      data: { updatesSeenAt: seenAt },
    });
    return { seen: true };
  });

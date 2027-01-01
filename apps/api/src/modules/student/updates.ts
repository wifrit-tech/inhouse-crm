import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { optionSelect, viewOption } from "../dropdowns/options.js";
import { requireStudent } from "./service.js";

type Tx = Prisma.TransactionClient;
export type UpdateType = "PAYMENT" | "APPLICATION" | "DOCUMENT" | "EXAM" | "INVITATION" | "VISA" | "BATCH" | "FLIGHT" | "GENERAL";
type StudentUpdate = { id: string; type: UpdateType; title: string; description: string; status: string | null; /** The name of an admission status. */ statusLabel?: string; createdAt: Date; /** A page of the student portal. */ link?: string };

const MAX_UPDATES = 100;
const PAYMENTS_PAGE = "/student-portal/payments";
const newestFirst = { orderBy: { createdAt: "desc" as const }, take: MAX_UPDATES };

const STATUS_CATEGORIES: Partial<Record<UpdateType, string>> = {
  APPLICATION: "college_application.status",
  EXAM: "college_application.exam_status",
  INVITATION: "college_application.invitation_status",
  VISA: "college_application.visa_status",
};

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
  // The history keeps the code of the chosen option, which can be an added one.
  const options = await tx.lookupValue.findMany({ where: { organizationId, category: { in: Object.values(STATUS_CATEGORIES) } }, select: { category: true, ...optionSelect } });
  return rows.map((row) => {
    const [type, title] = events[row.eventType] ?? ["APPLICATION", "Application status updated"];
    const option = options.find(({ category, code }) => category === STATUS_CATEGORIES[type] && code === row.newValue);
    return {
      id: `application-${row.id}`, type, title, description: row.studentMessage!, createdAt: row.createdAt,
      status: option ? viewOption(option).code : row.newValue,
      ...(option ? { statusLabel: option.label } : {}),
    };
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
    return { id: `update-${id}`, type: payment ? "PAYMENT" : "GENERAL", title, description: message, status: payment ? type.code : null, createdAt, ...(payment ? { link: PAYMENTS_PAGE } : {}) };
  });
};

const paymentProofUpdates = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentUpdate[]> => {
  const rows = await tx.paymentProof.findMany({
    where: { organizationId, payment: { studentId } },
    orderBy: { uploadedAt: "desc" },
    take: MAX_UPDATES,
    select: { id: true, uploadedAt: true, payment: { select: { status: true } } },
  });
  return rows.map(({ id, uploadedAt, payment: { status } }) => ({
    id: `proof-${id}`,
    type: "PAYMENT",
    title: "Payment receipt submitted",
    description: status === "PENDING" ? "The Accounts team will check your receipt." : "The Accounts team has checked this receipt.",
    status,
    createdAt: uploadedAt,
    link: PAYMENTS_PAGE,
  }));
};

/** Uploads and decisions of both verifications. Notes that staff wrote on an approval are never selected for the student. */
const verificationUpdates = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentUpdate[]> => {
  const rows = await tx.studentDocumentEvent.findMany({
    where: { organizationId, studentId },
    ...newestFirst,
    select: {
      id: true, action: true, level: true, remarks: true, createdAt: true, actor: { select: { role: true } },
      document: { select: { fileName: true, replacedAt: true, docTypeId: true, docType: { select: { label: true } } } },
    },
  });
  return rows.map(({ id, action, level, remarks, createdAt, actor, document }): StudentUpdate => {
    const name = document.docType?.label ?? "Document";
    const update = { id: `document-event-${id}`, type: "DOCUMENT" as const, createdAt };
    if (action === "UPLOADED")
      return !actor || actor.role === "STUDENT"
        ? { ...update, title: `${name} uploaded`, description: document.fileName, status: "UPLOADED" }
        : { ...update, title: `${name} added for you`, description: document.fileName, status: null };
    if (action === "REJECTED")
      return {
        ...update,
        title: `${name} rejected in Verification ${level}`,
        description: `Reason: ${remarks}`,
        status: "REJECTED",
        // After a new upload there is nothing left to do.
        ...(document.docTypeId && !document.replacedAt ? { link: `/student-portal/file-upload?document=${encodeURIComponent(document.docTypeId)}` } : {}),
      };
    return level === 1
      ? { ...update, title: `${name} approved in Verification 1`, description: "It now goes to Verification 2.", status: "APPROVED" }
      : { ...update, title: `${name} verified`, description: "It passed both verifications.", status: "VERIFIED" };
  });
};

/** Admission letters that staff added. They are not verified, so they have no history. */
const letterUpdates = async (tx: Tx, organizationId: string, studentId: string): Promise<StudentUpdate[]> => {
  const rows = await tx.studentDocument.findMany({
    where: { organizationId, studentId, verification: null },
    ...newestFirst,
    select: {
      id: true, fileKey: true, fileName: true, createdAt: true,
      docType: { select: { code: true, label: true } }, uploadedBy: { select: { role: true } },
    },
  });
  const linkedLetters = new Set((await tx.collegeApplication.findMany({
    where: { organizationId, studentId, letterFileKey: { not: null } },
    select: { letterFileKey: true },
  })).map(({ letterFileKey }) => letterFileKey));
  return rows.flatMap((row): StudentUpdate[] => {
    // The application history already announces letters uploaded for a college.
    if (row.docType?.code === "ADMISSION_LETTER" && (row.uploadedBy?.role === "ADMISSION" || (row.fileKey && linkedLetters.has(row.fileKey)))) return [];
    return [{
      id: `document-${row.id}`, type: "DOCUMENT", title: `${row.docType?.label ?? "Document"} added for you`,
      description: row.fileName, status: null, createdAt: row.createdAt,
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
  "refund.paid": ["PAYMENT", "Extra amount refunded"],
  "refund.kept": ["PAYMENT", "Extra amount kept in your fee"],
  "admission.invitation_file_uploaded": ["INVITATION", "Invitation letter available"],
  "admission.visa_file_uploaded": ["VISA", "Visa file available"],
  "admission.flight_ticket_updated": ["FLIGHT", "Flight details updated"],
  "admission.flight_ticket_uploaded": ["FLIGHT", "Flight ticket available"],
  "student.batch_updated": ["BATCH", "Batch updated"],
  "student.luggage_added": ["BATCH", "Luggage added"],
  "student.visa_alert": ["VISA", "Visa reminder"],
  "documents.verification_done": ["DOCUMENT", "Document Verification Done"],
};
const messageSchema = z.object({ message: z.string(), status: z.string().optional() });

/**
 * Reversal messages from before 2026-12-31 also have the reason that staff wrote. The saved message stays as it is, and
 * the student reads it without the reason. A message of an unknown form ends before the reason.
 */
export const withoutReversalReason = (message: string) =>
  message.replace(/^([\s\S]*? was reversed\.) Reason: [\s\S]*?( ₹-?[\d,.]+ is due now\.)?$/, "$1$2");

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
    const description = row.type === "consultancy.payment_reversed" ? withoutReversalReason(payload.data.message) : payload.data.message;
    return [{ id: `notice-${row.id}`, type, title, description, status, createdAt: row.createdAt, ...(type === "PAYMENT" ? { link: PAYMENTS_PAGE } : {}) }];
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
      verificationUpdates(tx, organizationId, studentId),
      letterUpdates(tx, organizationId, studentId),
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

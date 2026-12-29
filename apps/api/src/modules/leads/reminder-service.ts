import type { z } from "zod";
import { istInstant, reminderTimeError, type createLeadReminderSchema } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { LeadApiError } from "./http.js";
import { findVisibleLead, leadScopeWhere, type RequestActor } from "./service.js";

const BATCH_SIZE = 200;
const LIST_SIZE = 100;

const reminderSelect = {
  id: true,
  remindAt: true,
  note: true,
  notifiedAt: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.LeadReminderSelect;

/** Reminders of a lead the caller may already open, latest first. */
export const listLeadReminders = (tx: Prisma.TransactionClient, organizationId: string, leadId: string) =>
  tx.leadReminder.findMany({
    where: { organizationId, leadId },
    orderBy: [{ remindAt: "desc" }, { id: "desc" }],
    take: LIST_SIZE,
    select: reminderSelect,
  });

/** Saves a reminder for the signed-in user. The date and time are read as India time. */
export const createLeadReminder = (
  actor: RequestActor,
  leadId: string,
  input: z.infer<typeof createLeadReminderSchema>,
  now = new Date(),
) => {
  const wrong = reminderTimeError(input.date, input.time, now);
  const remindAt = istInstant(input.date, input.time);
  if (wrong || !remindAt)
    throw new LeadApiError(400, "INVALID_REMINDER_TIME", wrong?.message ?? "Choose a date and time.", wrong ? [wrong] : undefined);
  return tenantTransaction(actor.organizationId, async (tx) => {
    const lead = await findVisibleLead(tx, actor, leadId, await leadScopeWhere(tx, actor));
    if (!lead) throw new LeadApiError(404, "LEAD_NOT_FOUND", "Lead not found");
    const reminder = await tx.leadReminder.create({
      data: { organizationId: actor.organizationId, leadId, createdById: actor.userId, remindAt, note: input.note || null },
      select: reminderSelect,
    });
    await tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "lead.reminder_created",
        recordType: "Lead",
        recordId: leadId,
        metadata: { reminderId: reminder.id, remindAt: remindAt.toISOString() },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      },
    });
    return reminder;
  });
};

/**
 * Notifies the creator of every reminder that is due, and the active employee the lead is assigned to at that moment.
 * One person is never notified twice. Returns how many reminders were sent. Reminders on deleted leads are left out.
 */
export const sendDueReminders = (organizationId: string, now = new Date()) =>
  tenantTransaction(organizationId, async (tx) => {
    const due = await tx.leadReminder.findMany({
      where: { organizationId, notifiedAt: null, remindAt: { lte: now }, lead: { deletedAt: null } },
      orderBy: { remindAt: "asc" },
      take: BATCH_SIZE,
      select: { id: true, leadId: true, createdById: true, note: true, lead: { select: { name: true, assignedToId: true, assignedTo: { select: { status: true } } } } },
    });
    if (!due.length) return 0;
    // Only the rows this update changes are sent, so two API processes never notify twice.
    const claimed = await tx.leadReminder.updateManyAndReturn({
      where: { organizationId, id: { in: due.map(({ id }) => id) }, notifiedAt: null },
      data: { notifiedAt: now },
      select: { id: true },
    });
    const sending = new Set(claimed.map(({ id }) => id));
    await tx.notification.createMany({
      data: due.filter(({ id }) => sending.has(id)).flatMap(({ id, leadId, createdById, note, lead }) => {
        const assignee = lead.assignedTo?.status === "ACTIVE" ? lead.assignedToId : null;
        return [...new Set([createdById, ...(assignee ? [assignee] : [])])].map((userId) => ({
          organizationId,
          userId,
          type: "lead.reminder",
          payload: { leadId, reminderId: id, message: `Reminder for ${lead.name || "a lead without a name"}${note ? `: ${note}` : "."}` },
        }));
      }),
    });
    return sending.size;
  });

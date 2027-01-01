import { istDay } from "@crm/shared";
import { tenantTransaction } from "../../lib/prisma.js";
import { optionSelect, ruleCode, withOption } from "../dropdowns/options.js";
import { studentRecipients } from "./service.js";
import { addDays, calendarDay, dueVisaAlert, VISA_ALERT_DAYS, visaAlertMessage, visaCountdown, type VisaAlertDay } from "./visa-validity.js";

const PAGE_SIZE = 200;
interface DueAlert { applicationId: string; studentId: string; fullName: string; entryDate: string; daysPassed: number; alert: VisaAlertDay }

/** One page of received visas, in the order of their IDs, with the alerts that are due and not sent yet. */
const findDue = (organizationId: string, now: Date, after: string | undefined) =>
  tenantTransaction(organizationId, async (tx) => {
    const rows = await tx.collegeApplication.findMany({
      where: {
        organizationId,
        withdrawnAt: null,
        visaStatus: withOption("RECEIVED"),
        visaReceivedOn: { lte: new Date(addDays(istDay(now), -VISA_ALERT_DAYS[0])) },
        OR: [{ visaAlertDay: null }, { visaAlertDay: { lt: VISA_ALERT_DAYS.at(-1) } }],
        student: { cancelledAt: null },
        ...(after ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: PAGE_SIZE,
      select: {
        id: true, visaReceivedOn: true, visaAlertDay: true,
        student: {
          select: {
            id: true, fullName: true, departureAt: true, ticketStatus: { select: optionSelect },
            batchLinks: { where: { cancelledAt: null }, take: 1, select: { batch: { select: { flyStatus: true, departureDate: true } } } },
          },
        },
      },
    });
    const due = rows.flatMap(({ id, visaReceivedOn, visaAlertDay, student }): DueAlert[] => {
      const batch = student.batchLinks[0]?.batch;
      const visa = visaCountdown({
        visaReceived: true,
        visaReceivedOn,
        ticketBooked: ruleCode(student.ticketStatus) === "BOOKED",
        departureAt: student.departureAt,
        batchFlew: batch?.flyStatus === "FLY",
        batchDate: batch?.departureDate ?? null,
      }, now);
      const alert = visa && !visa.flownOn ? dueVisaAlert(visa.daysPassed) : null;
      return visa && alert && alert > (visaAlertDay ?? 0)
        ? [{ applicationId: id, studentId: student.id, fullName: student.fullName, entryDate: calendarDay(visaReceivedOn!), daysPassed: visa.daysPassed, alert }]
        : [];
    });
    return { due, next: rows.length === PAGE_SIZE ? rows.at(-1)!.id : undefined };
  });

const sendAlert = (organizationId: string, { applicationId, studentId, fullName, entryDate, daysPassed, alert }: DueAlert) =>
  tenantTransaction(organizationId, async (tx) => {
    // Only the row this update changes is sent, so two API processes never notify twice. Plain SQL leaves updatedAt
    // alone, because the application lists are sorted by it.
    const claimed = await tx.$executeRaw`
      UPDATE "CollegeApplication" SET "visaAlertDay" = ${alert}
      WHERE "id" = ${applicationId} AND "organizationId" = ${organizationId}
        AND "visaReceivedOn" = ${entryDate}::date AND coalesce("visaAlertDay", 0) < ${alert}`;
    if (!claimed) return false;
    const { studentUserId, staffIds } = await studentRecipients(tx, organizationId, studentId);
    const notice = (userId: string, reader: "student" | "staff") => ({
      organizationId,
      userId,
      type: "student.visa_alert",
      payload: { studentId, applicationId, day: alert, message: visaAlertMessage(alert, daysPassed, fullName, reader) },
    });
    await tx.notification.createMany({
      data: [...(studentUserId ? [notice(studentUserId, "student")] : []), ...staffIds.map((userId) => notice(userId, "staff"))],
    });
    return true;
  });

/** Sends every visa alert that is due and not sent yet. Returns for how many visas. */
export const sendVisaAlerts = async (organizationId: string, now = new Date()) => {
  let sent = 0;
  let after: string | undefined;
  do {
    const { due, next } = await findDue(organizationId, now, after);
    for (const alert of due) if (await sendAlert(organizationId, alert)) sent += 1;
    after = next;
  } while (after);
  return sent;
};

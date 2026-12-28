import { tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import type { PrismaClient } from "../../generated/prisma/client.js";

export const notificationOwnerWhere = (organizationId: string, userId: string) => ({
  organizationId,
  userId,
});

export const notificationReadWhere = (organizationId: string, userId: string, notificationId: string) => ({
  ...notificationOwnerWhere(organizationId, userId),
  id: notificationId,
  readAt: null,
});

export const listNotificationsInTransaction = async (
  tx: Pick<PrismaClient, "notification">,
  organizationId: string,
  userId: string,
) => {
  const where = notificationOwnerWhere(organizationId, userId);
  const [notifications, unreadCount] = await Promise.all([
    tx.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      select: { id: true, type: true, payload: true, readAt: true, createdAt: true },
    }),
    tx.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return { notifications, unreadCount };
};

export const listNotifications = (organizationId: string, userId: string) =>
  tenantTransaction(organizationId, (tx) => listNotificationsInTransaction(tx, organizationId, userId));

const LOGIN_ALERT_INTERVAL_MS = 30 * 60 * 1000;

/** Tells the assigned counsellor that their student signed in. A failed alert never blocks the login. */
export const notifyCounsellorOfStudentLogin = async (organizationId: string, userId: string) => {
  try {
    await tenantTransaction(organizationId, async (tx) => {
      const student = await tx.student.findFirst({
        where: { organizationId, userId, cancelledAt: null },
        select: { id: true, fullName: true, lead: { select: { assignedToId: true } } },
      });
      const counsellorId = student?.lead?.assignedToId;
      if (!student || !counsellorId) return;
      const alert = { organizationId, userId: counsellorId, type: "student.logged_in" };
      const recent = await tx.notification.findFirst({
        where: {
          ...alert,
          createdAt: { gt: new Date(Date.now() - LOGIN_ALERT_INTERVAL_MS) },
          payload: { path: ["studentId"], equals: student.id },
        },
        select: { id: true },
      });
      if (recent) return;
      await tx.notification.create({
        data: { ...alert, payload: { studentId: student.id, message: `${student.fullName} signed in to the student portal.` } },
      });
    });
  } catch (error) {
    console.error("STUDENT_LOGIN_ALERT_FAILED", error instanceof Error ? error.name : "UNKNOWN");
  }
};

export const markNotificationReadInTransaction = async (
  tx: Pick<PrismaClient, "notification">,
  organizationId: string,
  userId: string,
  notificationId: string,
) => {
  const where = notificationReadWhere(organizationId, userId, notificationId);
  const updated = await tx.notification.updateMany({ where, data: { readAt: new Date() } });
  if (updated.count !== 1)
    throw new ApiError(404, "NOTIFICATION_NOT_FOUND", "This notification is unavailable.");
  return { id: notificationId, read: true };
};

export const markNotificationRead = (organizationId: string, userId: string, notificationId: string) =>
  tenantTransaction(organizationId, (tx) => markNotificationReadInTransaction(tx, organizationId, userId, notificationId));

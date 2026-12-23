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

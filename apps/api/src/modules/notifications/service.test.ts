import assert from "node:assert/strict";
import test from "node:test";
import { listNotificationsInTransaction, markNotificationReadInTransaction, notificationOwnerWhere, notificationReadWhere } from "./service.js";

test("notification queries are scoped to the authenticated user and organization", () => {
  assert.deepEqual(notificationOwnerWhere("org-a", "user-a"), {
    organizationId: "org-a",
    userId: "user-a",
  });
  assert.notDeepEqual(notificationOwnerWhere("org-a", "user-a"), notificationOwnerWhere("org-b", "user-a"));
  assert.notDeepEqual(notificationOwnerWhere("org-a", "user-a"), notificationOwnerWhere("org-a", "user-b"));
});

test("mark as read targets one unread notification owned by the current user and organization", () => {
  assert.deepEqual(notificationReadWhere("org-a", "user-a", "notification-a"), {
    organizationId: "org-a",
    userId: "user-a",
    id: "notification-a",
    readAt: null,
  });
});

test("list query passes the authenticated user and organization to list and unread count", async () => {
  const calls: unknown[] = [];
  const tx = { notification: {
    findMany: async (input: unknown) => { calls.push(input); return []; },
    count: async (input: unknown) => { calls.push(input); return 2; },
  } };
  const result = await listNotificationsInTransaction(tx as never, "org-a", "user-a");
  assert.equal(result.unreadCount, 2);
  assert.deepEqual((calls[0] as { where: unknown }).where, { organizationId: "org-a", userId: "user-a" });
  assert.deepEqual((calls[1] as { where: unknown }).where, { organizationId: "org-a", userId: "user-a", readAt: null });
});

test("mark-as-read writes readAt only for the caller's unread record", async () => {
  let call: { where: unknown; data: { readAt: unknown } } | undefined;
  const tx = { notification: { updateMany: async (input: typeof call) => { call = input; return { count: 1 }; } } };
  const result = await markNotificationReadInTransaction(tx as never, "org-a", "user-a", "notification-a");
  assert.deepEqual(result, { id: "notification-a", read: true });
  assert.deepEqual(call?.where, { organizationId: "org-a", userId: "user-a", id: "notification-a", readAt: null });
  assert.ok(call?.data.readAt instanceof Date);
});

test("mark-as-read returns not found when the scoped update affects no owned unread row", async () => {
  const tx = { notification: { updateMany: async () => ({ count: 0 }) } };
  await assert.rejects(
    markNotificationReadInTransaction(tx as never, "org-a", "user-a", "other-user-notification"),
    (error: unknown) => error instanceof Error && "status" in error && error.status === 404,
  );
});

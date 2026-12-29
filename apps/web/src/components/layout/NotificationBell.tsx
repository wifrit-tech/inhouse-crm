"use client";

import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { AlarmClock, Bell, X } from "lucide-react";
import { notificationsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { NotificationItem } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const isUnread = (n: NotificationItem) => !n.isRead && !n.readAt;
const REMINDERS_SHOWN = 3;

/**
 * Unread lead reminders, also those that fell due while the employee was signed out. They stay until closed, and
 * closing one marks it as read. They are drawn in the page body, away from the usual messages at the bottom.
 */
function ReminderToasts({ reminders, onClose }: { reminders: NotificationItem[]; onClose: (reminder: NotificationItem) => void }) {
  if (!reminders.length) return null;
  const more = reminders.length - REMINDERS_SHOWN;
  return createPortal(
    <div aria-live="polite" className="pointer-events-none fixed right-4 top-20 z-[90] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5">
      {reminders.slice(0, REMINDERS_SHOWN).map((reminder) => (
        <div key={reminder.id} role="status" className="pointer-events-auto flex items-start gap-3 rounded-xl border border-amber-200 bg-white p-3.5 shadow-floating">
          <div className="rounded-lg bg-amber-50 p-1.5"><AlarmClock className="h-5 w-5 shrink-0 text-amber-600" /></div>
          <div className="min-w-0 flex-1 pt-0.5">
            <p className="text-sm font-semibold text-ink">Lead Reminder</p>
            <p className="mt-0.5 line-clamp-4 break-words text-xs text-ink-secondary">{reminder.payload?.message}</p>
          </div>
          <button type="button" onClick={() => onClose(reminder)} className="rounded-md p-1 text-ink-muted hover:bg-subtle hover:text-ink" aria-label="Close reminder and mark it as read">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      {more > 0 && <p className="pointer-events-auto self-end rounded-lg border border-borderline bg-white px-3 py-1.5 text-xs text-ink-secondary shadow-floating">{more} more {more === 1 ? "reminder" : "reminders"}</p>}
    </div>,
    document.body,
  );
}

/** Shared by the staff, Accounts and Admission screens. Kept fresh by useLiveData. */
export function NotificationBell() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  /** Reminders just closed. They hide at once, and come back only if they could not be marked as read. */
  const [closing, setClosing] = useState<string[]>([]);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const { items, meta } = unwrapList<NotificationItem>(await notificationsApi.list());
      if (!run.isCurrent()) return;
      setNotifications(items);
      setUnreadCount(Number(meta?.unreadCount ?? items.filter(isUnread).length));
    } catch {
      // Keep the last list. The next refresh tries again.
    }
    // The path is listed so that opening another page also refreshes the bell.
  }, [pathname]);
  const refresh = useLiveData(load);

  const markRead = async (notification: NotificationItem) => {
    if (!isUnread(notification)) return;
    await notificationsApi.markRead(notification.id).catch(() => undefined);
    await refresh();
  };

  const closeReminder = async (reminder: NotificationItem) => {
    setClosing((ids) => [...ids, reminder.id]);
    await markRead(reminder);
    setClosing((ids) => ids.filter((id) => id !== reminder.id));
  };

  return (
    <div className="relative">
      <ReminderToasts
        reminders={notifications.filter((n) => n.type === "lead.reminder" && isUnread(n) && !closing.includes(n.id))}
        onClose={(reminder) => void closeReminder(reminder)}
      />
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative rounded-lg border border-borderline bg-white p-2 text-ink-secondary hover:bg-subtle hover:text-ink"
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-expanded={open}
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-xl border border-borderline bg-white shadow-floating">
          <div className="flex items-center justify-between border-b border-borderline px-4 py-2.5">
            <span className="text-xs font-semibold text-ink">Notifications</span>
            <button type="button" onClick={() => setOpen(false)} className="text-xs text-ink-muted hover:text-ink">
              Close
            </button>
          </div>
          <div className="max-h-72 divide-y divide-borderline overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-ink-muted">You are all caught up.</p>
            ) : (
              notifications.slice(0, 8).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void markRead(n)}
                  className={cn(
                    "flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-slate-50",
                    isUnread(n) && "bg-brand-soft/35",
                  )}
                >
                  <p className="text-xs font-semibold text-ink">
                    {n.title || n.type?.replace(/[._]/g, " ") || "Notification"}
                  </p>
                  <p className="text-xs text-ink-secondary">{n.payload?.message || n.message || n.body || ""}</p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { notificationsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { NotificationItem } from "@/lib/types";

const REFRESH_INTERVAL_MS = 30_000;
const isUnread = (n: NotificationItem) => !n.isRead && !n.readAt;

/** Shared by the staff, Accounts and Admission screens. Refreshes every 30 seconds while the tab is visible. */
export function NotificationBell() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const { items, meta } = unwrapList<NotificationItem>(await notificationsApi.list());
      setNotifications(items);
      setUnreadCount(Number(meta?.unreadCount ?? items.filter(isUnread).length));
    } catch {
      // Keep the last list. The next refresh tries again.
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, pathname]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(refreshIfVisible, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [refresh]);

  const markRead = async (notification: NotificationItem) => {
    if (!isUnread(notification)) return;
    await notificationsApi.markRead(notification.id).catch(() => undefined);
    await refresh();
  };

  return (
    <div className="relative">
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

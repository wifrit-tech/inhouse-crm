"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { workspaceApi, type WorkspaceNotification } from "../lib/crm-workspace";

const localHref = (item: WorkspaceNotification, fallback: string) => {
  const value = item.payload?.link;
  if (typeof value === "string" && value.startsWith("/") && !value.startsWith("//")) return value;
  const applicationId = item.payload?.applicationId;
  if (typeof applicationId === "string") return `/admission/students/${encodeURIComponent(applicationId)}`;
  const studentId = item.payload?.studentId;
  if (typeof studentId === "string" && fallback !== "/student/portal") return `/dashboard/students/${encodeURIComponent(studentId)}`;
  const paymentId = item.payload?.paymentId;
  if (typeof paymentId === "string" && fallback !== "/student/portal") return `/dashboard/payments?paymentId=${encodeURIComponent(paymentId)}`;
  return fallback;
};

export function NotificationBell({ fallbackHref = "/dashboard" }: { fallbackHref?: string }) {
  const router = useRouter();
  const [items, setItems] = useState<WorkspaceNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const result = await workspaceApi.notifications();
      setItems(result.data?.notifications ?? []);
      setUnreadCount(result.data?.unreadCount ?? 0);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load notifications.");
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [refresh]);

  const markRead = async (item: WorkspaceNotification) => {
    if (item.readAt) return;
    try {
      await workspaceApi.markNotificationRead(item.id);
      setItems((current) => current.map((notification) => notification.id === item.id ? { ...notification, readAt: new Date().toISOString() } : notification));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not mark notification as read.");
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Notifications, ${unreadCount} unread`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative grid size-9 place-items-center rounded-full border border-slate-200 text-slate-700 hover:bg-slate-50"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
        {unreadCount > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[10px] font-semibold leading-5 text-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && (
        <section aria-label="Notifications" className="absolute right-0 top-11 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
          <div className="flex items-center justify-between px-2 py-2">
            <h2 className="text-sm font-semibold">Notifications</h2>
            <span className="text-xs text-slate-500">{unreadCount} unread</span>
          </div>
          {error && <p role="alert" className="px-2 py-2 text-xs text-rose-700">{error}</p>}
          {!items.length && <p className="px-2 py-4 text-sm text-slate-500">No notifications.</p>}
          <ul className="max-h-96 overflow-y-auto">
            {items.map((item) => {
              const payload = item.payload ?? {};
              const message = typeof payload.message === "string" ? payload.message : item.type.replaceAll(".", " ");
              const href = localHref(item, fallbackHref);
              return <li key={item.id} className={`rounded-lg ${item.readAt ? "" : "bg-teal-50"}`}>
                <Link href={href} onClick={(event) => { event.preventDefault(); void markRead(item).then(() => router.push(href)); }} className="block px-3 py-2.5 hover:bg-slate-50">
                  <span className="flex items-start gap-2 text-sm"><span className={`mt-1.5 size-2 shrink-0 rounded-full ${item.readAt ? "bg-slate-300" : "bg-teal-600"}`} /><span>{message}</span></span>
                  <time className="ml-4 mt-1 block text-[11px] text-slate-500">{new Date(item.createdAt).toLocaleString()}</time>
                </Link>
              </li>;
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

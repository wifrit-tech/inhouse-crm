"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CreditCard, FileText, GraduationCap, Mail, PencilLine, Plane, Stamp, Users, type LucideIcon } from "lucide-react";
import { OptionBadge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { cn, formatDateTime } from "@/lib/cn";
import type { StudentUpdateType } from "@/lib/types";
import { useStudentUpdates } from "../updates-context";

const types: Record<StudentUpdateType, { label: string; icon: LucideIcon; tone: string }> = {
  PAYMENT: { label: "Payments", icon: CreditCard, tone: "bg-emerald-50 text-emerald-600" },
  APPLICATION: { label: "Applications", icon: GraduationCap, tone: "bg-indigo-50 text-indigo-600" },
  DOCUMENT: { label: "Documents", icon: FileText, tone: "bg-amber-50 text-amber-600" },
  EXAM: { label: "Exam / Interview", icon: PencilLine, tone: "bg-sky-50 text-sky-600" },
  INVITATION: { label: "Invitation", icon: Mail, tone: "bg-rose-50 text-rose-600" },
  VISA: { label: "Visa", icon: Stamp, tone: "bg-indigo-50 text-indigo-600" },
  BATCH: { label: "Batch", icon: Users, tone: "bg-emerald-50 text-emerald-600" },
  FLIGHT: { label: "Flight Ticket", icon: Plane, tone: "bg-sky-50 text-sky-600" },
  GENERAL: { label: "Other", icon: Bell, tone: "bg-slate-100 text-slate-600" },
};

export default function StudentUpdatesPage() {
  const { updates, unreadCount, state, markSeen } = useStudentUpdates();
  const [filter, setFilter] = useState<StudentUpdateType | "">("");
  // Opening the page marks everything as seen, but what was new stays marked until the student leaves.
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const newest = updates[0]?.createdAt;

  useEffect(() => {
    if (!unreadCount || !newest) return;
    setNewIds((ids) => new Set([...ids, ...updates.filter(({ unread }) => unread).map(({ id }) => id)]));
    void markSeen(newest);
    // Runs again only when something new arrives.
  }, [newest, unreadCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const visible = filter ? updates.filter(({ type }) => type === filter) : updates;

  return <div className="space-y-5">
    <div><h2 className="text-2xl font-semibold text-ink">Updates</h2><p className="mt-1 text-sm text-ink-secondary">Everything that happened with your application, newest first.</p></div>
    <div role="group" aria-label="Filter updates by type" className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      {([["", "All"], ...Object.entries(types).map(([type, { label }]) => [type, label])] as Array<[StudentUpdateType | "", string]>).map(([type, label]) =>
        <button key={type || "ALL"} type="button" aria-pressed={filter === type} onClick={() => setFilter(type)} className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors", filter === type ? "border-brand bg-brand text-white" : "border-borderline bg-white text-ink-secondary hover:text-ink")}>{label}</button>)}
    </div>
    {visible.length ? <Card className="divide-y divide-borderline">
      {visible.map((update) => {
        const { icon: Icon, tone } = types[update.type] ?? types.GENERAL;
        const isNew = update.unread || newIds.has(update.id);
        return <article key={update.id} className={cn("flex gap-3 p-4 sm:gap-4 sm:p-5", isNew && "bg-brand-soft/40")}>
          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-sm font-semibold text-ink">{update.title}</h3>
              {isNew && <span className="h-2 w-2 rounded-full bg-brand"><span className="sr-only">New</span></span>}
              {update.status && <OptionBadge status={{ code: update.status, label: update.statusLabel }} />}
            </div>
            <p className="mt-1 break-words text-sm text-ink-secondary">{update.description}</p>
            {update.link && <Link href={update.link} className="mt-2 inline-flex rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-hover">{update.type === "PAYMENT" ? "View Payments" : "Re-upload"}</Link>}
            <time dateTime={update.createdAt} className="mt-1.5 block text-xs text-ink-muted">{formatDateTime(update.createdAt)}</time>
          </div>
        </article>;
      })}
    </Card> : <Card className="p-8 text-center">
      <Bell className="mx-auto h-8 w-8 text-ink-muted" />
      <p className="mt-3 text-sm font-medium text-ink">{state === "loading" ? "Loading your updates…" : state === "failed" ? "Your updates could not be loaded" : filter ? `No ${types[filter].label.toLowerCase()} updates yet` : "No updates yet"}</p>
      {state !== "loading" && <p className="mt-1 text-sm text-ink-muted">{state === "failed" ? "Check your connection. This page tries again by itself." : "News about your payments, documents and applications will appear here."}</p>}
    </Card>}
  </div>;
}

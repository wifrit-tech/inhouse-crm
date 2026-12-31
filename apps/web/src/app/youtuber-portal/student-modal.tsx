"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight, BookOpen, CalendarClock, GraduationCap, Mail, MapPin, Megaphone, Pencil, Phone, Sparkles, StickyNote, UserCheck, X, XCircle,
  type LucideIcon,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/Badge";
import { Tabs } from "@/components/ui/Tabs";
import { youTubersApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn, formatDate, formatDateTime, humanizeEnum } from "@/lib/cn";
import type { YouTuberDashboard, YouTuberStudent } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { LoadState } from "./dashboard-data";

type Row = YouTuberDashboard["leads"][number];
type Activity = YouTuberStudent["activities"][number];

/** Matches the duration classes below. */
const ANIMATION_MS = 200;

/** Stored as 91 and ten digits. */
export const formatPhone = (phone?: string | null) => {
  const match = /^91(\d{5})(\d{5})$/.exec(phone ?? "");
  return match ? `+91 ${match[1]} ${match[2]}` : phone || "";
};
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "?";

/** Read-only details of one student. Render it only while a student is chosen. */
export function StudentModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    // The browser keeps focus inside a modal dialog and returns it to the view button afterwards.
    element?.showModal();
    // A short wait lets the browser paint the starting position, so the opening is animated.
    const start = setTimeout(() => setShown(true), 20);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(start);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      document.body.style.overflow = overflow;
      element?.close();
    };
  }, []);

  const close = () => {
    if (timer.current) return;
    setShown(false);
    timer.current = setTimeout(onClose, ANIMATION_MS);
  };

  return (
    <dialog
      ref={dialog}
      aria-label={`Details of ${row.name || "student"}`}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={(event) => {
        // Browsers may close on a second Escape without asking first.
        if (!event.currentTarget.open) onClose();
      }}
      className="fixed inset-0 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center bg-transparent p-3 backdrop:bg-transparent sm:p-6"
    >
      <div
        aria-hidden="true"
        onClick={close}
        className={cn("absolute inset-0 bg-slate-900/50 backdrop-blur-sm transition-opacity duration-200 motion-reduce:transition-none", shown ? "opacity-100" : "opacity-0")}
      />
      <div
        className={cn(
          "relative flex h-[min(44rem,100%)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white text-ink shadow-2xl transition duration-200 motion-reduce:transition-none",
          shown ? "translate-y-0 scale-100 opacity-100 ease-out" : "translate-y-6 scale-95 opacity-0 ease-in",
        )}
      >
        <header className="relative shrink-0 overflow-hidden bg-gradient-to-br from-brand to-violet-500 px-5 py-6 text-white sm:px-7">
          <span aria-hidden="true" className="absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10" />
          <span aria-hidden="true" className="absolute -bottom-20 right-24 h-36 w-36 rounded-full bg-white/10" />
          <div className="relative flex items-center gap-4 pr-10">
            <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20 text-lg font-bold ring-1 ring-white/40">
              {initials(row.name)}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{row.name || "Unnamed"}</h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge status={row.status} />
                <span>Added {formatDate(row.createdAt)}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={close}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 transition hover:rotate-90 hover:bg-white/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <StudentDetails id={row.id} />
      </div>
    </dialog>
  );
}

function StudentDetails({ id }: { id: string }) {
  const [student, setStudent] = useState<YouTuberStudent | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("overview");

  const load = useCallback(async (run: LiveRun) => {
    try {
      const next = unwrapData<YouTuberStudent>(await youTubersApi.student(id));
      if (!run.isCurrent()) return;
      setStudent(next);
      setError("");
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      setError(err instanceof Error ? err.message : "Could not load this student. Please try again.");
    }
  }, [id]);
  const reload = useLiveData(load);

  if (!student) return <div className="flex-1 p-6"><LoadState error={error} onRetry={reload} /></div>;
  return (
    <>
      <div className="shrink-0 border-b border-borderline px-5 py-3 sm:px-7">
        <Tabs
          active={tab}
          onChange={setTab}
          items={[
            { id: "overview", label: "Overview" },
            { id: "activities", label: "Activities", count: student.activities.length },
          ]}
        />
      </div>
      <div className="flex-1 overflow-y-auto bg-slate-50/60 p-4 sm:px-7 sm:py-5">
        {tab === "overview" ? <Overview student={student} /> : <Activities items={student.activities} />}
      </div>
    </>
  );
}

function Overview({ student: s }: { student: YouTuberStudent }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Highlight icon={Phone} label="Phone" value={formatPhone(s.phone)} href={s.phone ? `tel:+${s.phone}` : undefined} />
        <Highlight icon={Mail} label="Email" value={s.email} href={s.email ? `mailto:${s.email}` : undefined} />
        <Highlight icon={BookOpen} label="Course" value={s.course} />
        <Highlight icon={UserCheck} label="Counsellor" value={s.assignedToName} empty="Not assigned yet" />
      </div>
      <Section
        icon={MapPin}
        title="Location & Contact"
        fields={[
          ["State", s.state],
          ["City", s.city],
          ["Area", s.areaName],
          ["Pincode", s.pincode],
          ["Address", s.address],
          ["Alternate Phone", formatPhone(s.alternatePhone)],
        ]}
      />
      <Section
        icon={GraduationCap}
        title="Student"
        fields={[
          ["Parent Name", s.parentName],
          ["Date of Birth", s.dateOfBirth && formatDate(s.dateOfBirth)],
          ["Gender", s.gender && humanizeEnum(s.gender)],
          ["NEET Score", s.neetScore?.toString()],
          ["H.S. Score", s.hsScore != null ? `${s.hsScore}%` : null],
          ["H.S. Pass Year", s.hsPassYear?.toString()],
        ]}
      />
      <Section
        icon={Megaphone}
        title="Enquiry"
        fields={[
          ["Source", s.source === "YOUTUBE" ? "YouTube" : s.source && humanizeEnum(s.source)],
          ["Campaign", s.campaign],
          ["Purpose", s.purpose && humanizeEnum(s.purpose)],
          ["Priority", s.priority && humanizeEnum(s.priority)],
          ["Branch", s.branchName],
          ["Enquiry Date", s.enquiryDate && formatDate(s.enquiryDate)],
          ["Next Follow-up", s.nextFollowUpAt && formatDateTime(s.nextFollowUpAt)],
          ["Created", formatDateTime(s.createdAt)],
        ]}
      />
      {s.assignments.length > 0 && (
        <section className="rounded-2xl border border-borderline bg-white p-4">
          <SectionTitle icon={UserCheck} title="Assignment History" />
          <ul className="mt-3 space-y-3">
            {s.assignments.map((a) => (
              <li key={a.id} className="text-sm">
                <span className="flex flex-wrap items-center gap-1.5 font-medium">
                  {a.from || "Unassigned"} <ArrowRight aria-label="to" className="h-3.5 w-3.5 text-ink-muted" /> {a.to || "Unassigned"}
                </span>
                <span className="text-xs text-ink-secondary">By {a.by || "System"} • {formatDateTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Highlight({ icon: Icon, label, value, href, empty = "Not added" }: { icon: LucideIcon; label: string; value?: string | null; href?: string; empty?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-borderline bg-white p-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><Icon className="h-4 w-4" /></span>
      <div className="min-w-0">
        <p className="text-xs text-ink-secondary">{label}</p>
        {value ? (
          href ? <a href={href} title={value} className="block truncate text-sm font-semibold hover:text-brand hover:underline">{value}</a>
            : <p title={value} className="truncate text-sm font-semibold">{value}</p>
        ) : (
          <p className="text-sm text-ink-muted">{empty}</p>
        )}
      </div>
    </div>
  );
}

function SectionTitle({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return <h3 className="flex items-center gap-2 text-sm font-semibold"><Icon className="h-4 w-4 text-brand" /> {title}</h3>;
}

/** Shows only what is filled in, and names the rest in one line. */
function Section({ icon, title, fields }: { icon: LucideIcon; title: string; fields: Array<[string, string | null | undefined]> }) {
  const filled = fields.filter(([, value]) => value);
  const missing = fields.filter(([, value]) => !value).map(([label]) => label);
  return (
    <section className="rounded-2xl border border-borderline bg-white p-4">
      <SectionTitle icon={icon} title={title} />
      {filled.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {filled.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-ink-secondary">{label}</dt>
              <dd className="mt-0.5 break-words text-sm font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {missing.length > 0 && <p className={cn("mt-3 text-xs text-ink-muted", filled.length > 0 && "border-t border-borderline pt-3")}>Not added yet: {missing.join(", ")}</p>}
    </section>
  );
}

const ACTIVITY_STYLE: Record<string, { icon: LucideIcon; tone: string; label?: string }> = {
  CREATED: { icon: Sparkles, tone: "bg-emerald-50 text-emerald-600", label: "Student Added" },
  ASSIGNED: { icon: UserCheck, tone: "bg-indigo-50 text-indigo-600" },
  REASSIGNED: { icon: UserCheck, tone: "bg-indigo-50 text-indigo-600" },
  FOLLOW_UP_SET: { icon: CalendarClock, tone: "bg-amber-50 text-amber-600", label: "Follow-up Scheduled" },
  FOLLOW_UP_COMPLETED: { icon: Phone, tone: "bg-emerald-50 text-emerald-600", label: "Follow-up Completed" },
  STATUS_CHANGED: { icon: ArrowRight, tone: "bg-sky-50 text-sky-600" },
  NOTE_ADDED: { icon: StickyNote, tone: "bg-slate-100 text-slate-600" },
  MARKED_LOST: { icon: XCircle, tone: "bg-rose-50 text-rose-600" },
};

const activityText = (a: Activity) =>
  [
    a.assignee && `${a.assignee.from || "Unassigned"} → ${a.assignee.to || "Unassigned"}`,
    a.status && `${humanizeEnum(a.status.from)} → ${humanizeEnum(a.status.to)}`,
    a.callOutcome && humanizeEnum(a.callOutcome),
    a.scheduledAt && `For ${formatDateTime(a.scheduledAt)}`,
  ].filter(Boolean).join(" • ");

function Activities({ items }: { items: Activity[] }) {
  if (!items.length) return <p className="py-12 text-center text-sm text-ink-muted">No activities recorded yet.</p>;
  return (
    <ol>
      {items.map((a, index) => {
        const { icon: Icon, tone, label } = ACTIVITY_STYLE[a.title] ?? { icon: Pencil, tone: "bg-slate-100 text-slate-600" };
        return (
          <li key={a.id} className="relative flex gap-3 pb-4 last:pb-0">
            {index < items.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[1.1875rem] top-10 w-px bg-borderline" />}
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", tone)}><Icon className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1 rounded-2xl border border-borderline bg-white p-3.5">
              <p className="text-sm font-semibold">{label ?? humanizeEnum(a.title)}</p>
              {activityText(a) && <p className="mt-0.5 text-sm text-ink-secondary">{activityText(a)}</p>}
              <p className="mt-1 text-xs text-ink-muted">{a.actorName || "System"} • {formatDateTime(a.createdAt)}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

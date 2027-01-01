import React from "react";
import { cn, humanizeEnum, statusCodeOf, type StatusRef } from "@/lib/cn";

export type BadgeTone = "emerald" | "amber" | "rose" | "sky" | "indigo" | "slate";

const toneMap: Record<BadgeTone, string> = {
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  amber: "bg-amber-50 text-amber-700 border-amber-200/80",
  rose: "bg-rose-50 text-rose-700 border-rose-200/80",
  sky: "bg-sky-50 text-sky-700 border-sky-200/80",
  indigo: "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  slate: "bg-slate-100 text-slate-600 border-slate-200/80",
};

export function Badge({
  tone = "slate",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium",
        toneMap[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function statusTone(status?: StatusRef): BadgeTone {
  const s = statusCodeOf(status).toUpperCase();
  if (
    s.includes("VERIFIED") ||
    s.includes("APPROVED") ||
    s.includes("LETTER_RECEIVED") ||
    s.includes("ACTIVE") ||
    s.includes("COMPLETED") ||
    s.includes("CONFIRMED") ||
    s.includes("CONVERTED") ||
    s.includes("ADMITTED") ||
    s.includes("REGISTERED")
  ) {
    return "emerald";
  }
  if (
    s.includes("REJECT") ||
    s.includes("CANCEL") ||
    s.includes("FAILED") ||
    s.includes("SUSPEND") ||
    s.includes("INACTIVE") ||
    s.includes("WITHDRAW") ||
    s.includes("DEACTIVATED") ||
    s.includes("MISSED") ||
    s.includes("OVERDUE") ||
    s === "LOST" ||
    s === "INVALID"
  ) {
    return "rose";
  }
  if (
    s.includes("PENDING") ||
    s.includes("REVIEW") ||
    s.includes("REUPLOAD") ||
    s.includes("HOLD") ||
    s.includes("NOT_SURE") ||
    s.includes("DUPLICATE")
  ) {
    return "amber";
  }
  if (
    s.includes("APPLIED") ||
    s.includes("SCHEDULED") ||
    s.includes("NEW") ||
    s.includes("READY") ||
    s.includes("SUBMITTED") ||
    s.includes("FOLLOW")
  ) {
    return "sky";
  }
  return "indigo";
}

/** A status of an admission, under the name it has in Settings > Dropdowns. Its colour follows the built-in option. */
export function OptionBadge({ status }: { status?: StatusRef }) {
  const name = typeof status === "object" ? status?.label : null;
  return <Badge tone={statusTone(status)}>{name || humanizeEnum(statusCodeOf(status) || null)}</Badge>;
}

export function StatusBadge({ status }: { status?: StatusRef }) {
  return <Badge tone={statusTone(status)}>{humanizeEnum(statusCodeOf(status) || null)}</Badge>;
}

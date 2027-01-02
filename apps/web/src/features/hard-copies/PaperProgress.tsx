import React from "react";
import { HARD_COPY_LABELS, hardCopyProgress, MANDATORY_HARD_COPIES, OPTIONAL_HARD_COPIES, type HardCopyDocument } from "@crm/shared/hard-copies";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";

export const papersOf = (documents: Partial<Record<HardCopyDocument, unknown>>) => Object.keys(documents) as HardCopyDocument[];
const names = (documents: readonly HardCopyDocument[]) => documents.map((document) => HARD_COPY_LABELS[document]).join(", ");
/** The mandatory papers that are not with us, as a text. Empty when they are complete. */
export const missingMandatory = (withUs: readonly HardCopyDocument[]) => names(MANDATORY_HARD_COPIES.filter((document) => !withUs.includes(document)));

/** Mandatory with a bar, because it decides the list, and optional below it as a plain number. After a complete handover only Complete. */
export function PaperProgress({ withUs, handedOver = false, children }: { withUs: readonly HardCopyDocument[]; handedOver?: boolean; children?: React.ReactNode }) {
  if (handedOver) return <div className="min-w-40 text-xs"><Badge tone="emerald">Complete</Badge>{children}</div>;
  const { mandatory, optional, complete } = hardCopyProgress(withUs), total = MANDATORY_HARD_COPIES.length;
  const optionalNames = names(OPTIONAL_HARD_COPIES.filter((document) => withUs.includes(document)));
  return (
    <div className="min-w-40 text-xs">
      <p className="flex items-center justify-between gap-3 text-ink-secondary">Mandatory<span className={cn("font-semibold tabular-nums", complete ? "text-emerald-700" : "text-ink")}>{mandatory}/{total}</span></p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <div className={cn("h-full rounded-full transition-all", complete ? "bg-emerald-500" : "bg-amber-400")} style={{ width: `${(mandatory / total) * 100}%` }} />
      </div>
      {!complete && <p className="mt-1 text-amber-700">Missing: {missingMandatory(withUs)}</p>}
      <p className="mt-1.5 flex items-center justify-between gap-3 text-ink-secondary">Optional<span className="font-semibold tabular-nums text-ink">{optional}/{OPTIONAL_HARD_COPIES.length}</span></p>
      {optionalNames && <p className="mt-0.5 text-ink-muted">{optionalNames}</p>}
      {children}
    </div>
  );
}

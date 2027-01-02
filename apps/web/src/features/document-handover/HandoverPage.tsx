"use client";

import React, { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CalendarCheck, CalendarDays, FileClock, PackageCheck } from "lucide-react";
import { HANDOVER_STATUS_LABELS } from "@crm/shared/hard-copies";
import { istDay } from "@crm/shared/ist";
import { PageHeader } from "@/components/layout/PageHeader";
import { useDocumentData } from "@/features/documents/useDocumentData";
import { paperPortal } from "@/features/hard-copies/nav";
import { StatCards } from "@/features/hard-copies/StatCards";
import { HistoryList } from "./HistoryList";
import { handoverApi, type HandoverReference, type HandoverStats } from "./types";
import { WithUsList } from "./WithUsList";

export type HandoverView = "give" | "history";
const TEXTS = {
  give: { title: "Give Documents", subtitle: "Give the original documents back to the student. The student and a parent sign for them." },
  history: { title: "Handover History", subtitle: "Every handover with its signed receipt." },
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** One of the two pages of Document Handover, with the numbers that lead to their lists. */
export function HandoverPage({ view }: { view: HandoverView }) {
  const base = `${paperPortal(usePathname())}/document-handover`, params = useSearchParams();
  const status = params.get("status") === "INCOMPLETE" ? "INCOMPLETE" : "READY";
  const day = (name: "from" | "to") => (DAY.test(params.get(name) ?? "") ? params.get(name)! : "");
  const from = day("from"), to = day("to");
  // Each card opens its list without filters, also when that list is already on the screen.
  const [round, setRound] = useState(0);
  const { data: stats, error, reload } = useDocumentData<HandoverStats>(handoverApi.stats);
  const { data: reference } = useDocumentData<HandoverReference>(handoverApi.referenceData);
  const giveHref = (value: typeof status) => `${base}/give${value === "INCOMPLETE" ? "?status=INCOMPLETE" : ""}`;
  const historyHref = (first: string, last: string) => {
    const query = new URLSearchParams({ ...(first ? { from: first } : {}), ...(last ? { to: last } : {}) }).toString();
    return `${base}/history${query ? `?${query}` : ""}`;
  };
  // On the first day of a month both cards open the same days, and both are then marked.
  const today = stats?.today ?? istDay(new Date()), monthStart = stats?.monthStart ?? `${today.slice(0, 7)}-01`;
  return (
    <>
      <PageHeader title={TEXTS[view].title} subtitle={TEXTS[view].subtitle} />
      <StatCards
        label="Document Handover numbers"
        current={view === "give" ? giveHref(status) : historyHref(from, to)}
        failed={Boolean(error)}
        onOpen={() => setRound((count) => count + 1)}
        cards={[
          { label: HANDOVER_STATUS_LABELS.READY, value: stats?.ready, hint: stats?.cancelled ? `${stats.cancelled} cancelled` : "Mandatory complete", icon: PackageCheck, tone: "emerald", href: giveHref("READY") },
          { label: HANDOVER_STATUS_LABELS.INCOMPLETE, value: stats?.incomplete, hint: "Mandatory missing", icon: FileClock, tone: "amber", href: giveHref("INCOMPLETE") },
          { label: "Handed Over Today", value: stats?.handedOverToday, icon: CalendarCheck, tone: "sky", href: historyHref(today, today) },
          { label: "Handed Over This Month", value: stats?.handedOverThisMonth, hint: stats ? `${stats.handedOverTotal} in total` : undefined, icon: CalendarDays, tone: "indigo", href: historyHref(monthStart, today) },
        ]}
      />
      {view === "history"
        ? <HistoryList key={round} reference={reference} from={from} to={to} hrefFor={historyHref} />
        : <WithUsList key={round} reference={reference} status={status} hrefFor={giveHref} onChanged={() => void reload()} />}
    </>
  );
}

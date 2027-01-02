"use client";

import React, { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FileClock, FolderCheck, FolderX, Users } from "lucide-react";
import { HARD_COPY_STATUSES, type HardCopyStatus } from "@crm/shared/hard-copies";
import { PageHeader } from "@/components/layout/PageHeader";
import { useBatchList } from "@/features/batches/hooks";
import { EMPTY_FILTERS } from "@/features/batches/types";
import { useDocumentData } from "@/features/documents/useDocumentData";
import type { BatchQuery } from "@/lib/api";
import { HardCopyFilters } from "./HardCopyFilters";
import { HardCopyList } from "./HardCopyList";
import { HardCopySummary } from "./HardCopySummary";
import { paperPortal } from "./nav";
import { ReceiveModal } from "./ReceiveModal";
import { StatCards } from "./StatCards";
import { hardCopiesApi, NO_PAPER_FILTERS, paperQuery, type HardCopyReference, type HardCopyRow, type HardCopyStats, type PaperFilters } from "./types";

const VIEWS = {
  "not-received": { status: "NOT_RECEIVED", title: "Hard Copy: Not Received", subtitle: "Students whose Passport or 12th Marksheet is not with us yet." },
  received: { status: "RECEIVED", title: "Hard Copy: Received", subtitle: "Students whose Passport and 12th Marksheet are with us. Optional documents can still be added." },
  report: { status: "", title: "Hard Copy: Report", subtitle: "All active students, with the date and the receiver of each document." },
} as const;
export type HardCopyView = keyof typeof VIEWS;

/** One of the three Hard Copy pages, with the numbers that lead to the others. */
export function HardCopyPage({ view }: { view: HardCopyView }) {
  const base = `${paperPortal(usePathname())}/hard-copies`, asked = useSearchParams().get("status");
  const reportStatus = view === "report" ? (HARD_COPY_STATUSES.find((status) => status === asked) ?? "") : "";
  // Each card opens its list without filters, also when that list is already on the screen.
  const [round, setRound] = useState(0);
  const { data: stats, error, reload } = useDocumentData<HardCopyStats>(hardCopiesApi.stats);
  const { data: reference } = useDocumentData<HardCopyReference>(hardCopiesApi.referenceData);
  const report = (status: string) => `${base}/report${status ? `?status=${status}` : ""}`;
  return (
    <>
      <PageHeader title={VIEWS[view].title} subtitle={VIEWS[view].subtitle} />
      <StatCards
        label="Hard Copy numbers"
        current={view === "report" ? report(reportStatus) : `${base}/${view}`}
        failed={Boolean(error)}
        onOpen={() => setRound((count) => count + 1)}
        cards={[
          { label: "Total Students", value: stats?.total, hint: "Active registrations", icon: Users, tone: "indigo", href: report("") },
          { label: "Received", value: stats?.received, hint: "Mandatory complete", icon: FolderCheck, tone: "emerald", href: `${base}/received` },
          { label: "Not Received", value: stats?.notReceived, hint: stats?.handedOver ? `${stats.handedOver} already handed over` : "Mandatory missing", icon: FileClock, tone: "amber", href: `${base}/not-received` },
          { label: "Cancelled, Documents With Us", value: stats?.cancelled, hint: "To be given back", icon: FolderX, tone: "rose", href: report("CANCELLED") },
        ]}
      />
      <Students key={round} view={view} base={base} reportStatus={reportStatus} reference={reference} onChanged={() => void reload()} />
    </>
  );
}

function Students({ view, base, reportStatus, reference, onChanged }: { view: HardCopyView; base: string; reportStatus: HardCopyStatus | ""; reference: HardCopyReference | null; onChanged: () => void }) {
  const router = useRouter();
  const [paper, setPaper] = useState<PaperFilters>(NO_PAPER_FILTERS);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<HardCopyRow | null>(null);
  const report = view === "report", status = report ? reportStatus : VIEWS[view].status;
  const chosen = useMemo((): BatchQuery => ({ ...paperQuery(paper), ...(status ? { status } : {}) }), [paper, status]);
  const fetchPage = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await hardCopiesApi.list({ ...query, ...chosen });
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [chosen]);
  const list = useBatchList<HardCopyRow>(fetchPage), { filters, setFilters, setPage } = list;
  const conditions = useMemo(() => ({ ...list.conditions, ...chosen }), [chosen, list.conditions]);
  // The status is in the address, so a refresh keeps it and a card can open it.
  const setStatus = (value: HardCopyStatus | "") => {
    router.replace(`${base}/report${value ? `?status=${value}` : ""}`, { scroll: false });
    setPage(1);
  };
  return (
    <>
      <HardCopyFilters
        reference={reference}
        filters={filters}
        onFilters={setFilters}
        paper={paper}
        onPaper={(values) => {
          setPaper(values);
          setPage(1);
        }}
        status={status}
        onStatus={report ? setStatus : undefined}
        onClear={() => {
          setFilters(EMPTY_FILTERS);
          setPaper(NO_PAPER_FILTERS);
          if (reportStatus) setStatus("");
        }}
      />
      {report && <HardCopySummary conditions={conditions} />}
      <HardCopyList list={list} status={status} report={report} failed={failed} conditions={conditions} base={base} onOpen={setOpen} />
      {open && (
        <ReceiveModal
          studentId={open.studentId}
          name={open.fullName}
          onClose={() => setOpen(null)}
          onChanged={() => {
            void list.reload();
            onChanged();
          }}
        />
      )}
    </>
  );
}

"use client";

import React, { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { HardCopyStatus } from "@crm/shared/hard-copies";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { useBatchList } from "@/features/batches/hooks";
import { EMPTY_FILTERS } from "@/features/batches/types";
import { useDocumentData } from "@/features/documents/useDocumentData";
import type { BatchQuery } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { HardCopyFilters } from "./HardCopyFilters";
import { HardCopyList } from "./HardCopyList";
import { HardCopySummary } from "./HardCopySummary";
import { ReceiveModal } from "./ReceiveModal";
import { hardCopiesApi, NO_PAPER_FILTERS, paperQuery, type HardCopyReference, type HardCopyRow, type PaperFilters, type TabCounts } from "./types";

const TABS = { "not-received": "NOT_RECEIVED", received: "RECEIVED", report: "" } as const;
type Tab = keyof typeof TABS;

/** Hard Copy: Not Received, Received and the report. The tab is in the address, so a page refresh keeps it. */
export function HardCopyPage() {
  const router = useRouter(), pathname = usePathname(), asked = useSearchParams().get("tab");
  const tab: Tab = asked && Object.hasOwn(TABS, asked) ? (asked as Tab) : "not-received";
  const [reportStatus, setReportStatus] = useState<HardCopyStatus | "">("");
  const [paper, setPaper] = useState<PaperFilters>(NO_PAPER_FILTERS);
  const [counts, setCounts] = useState<TabCounts | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<HardCopyRow | null>(null);
  const report = tab === "report", status = report ? reportStatus : TABS[tab];
  const { data: reference } = useDocumentData<HardCopyReference>(hardCopiesApi.referenceData);

  const chosen = useMemo((): BatchQuery => ({ ...paperQuery(paper), ...(status ? { status } : {}) }), [paper, status]);
  const fetchPage = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await hardCopiesApi.list({ ...query, ...chosen });
      setCounts((unwrapList(reply).meta?.counts as TabCounts | undefined) ?? null);
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [chosen]);
  const list = useBatchList<HardCopyRow>(fetchPage);
  const { filters, setFilters, setPage } = list;
  const conditions = useMemo(() => ({ ...list.conditions, ...chosen }), [chosen, list.conditions]);

  const items = [
    { id: "not-received", label: "Not Received", count: counts?.NOT_RECEIVED },
    { id: "received", label: "Received", count: counts?.RECEIVED },
    { id: "report", label: "Report" },
  ];
  return (
    <>
      <PageHeader title="Hard Copy" subtitle="The paper documents the office received from registered students. A document can be received only after its soft copy is verified." />
      <Tabs
        className="mb-4"
        variant="underline"
        items={items}
        active={tab}
        onChange={(id) => {
          setPage(1);
          router.replace(`${pathname}?tab=${id}`, { scroll: false });
        }}
      />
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
        onStatus={report ? (value) => {
          setReportStatus(value);
          setPage(1);
        } : undefined}
        onClear={() => {
          setFilters(EMPTY_FILTERS);
          setPaper(NO_PAPER_FILTERS);
          setReportStatus("");
        }}
      />
      {report && <HardCopySummary conditions={conditions} />}
      <HardCopyList key={tab} list={list} status={status} report={report} failed={failed} conditions={conditions} onOpen={setOpen} />
      {open && <ReceiveModal studentId={open.studentId} name={open.fullName} onClose={() => setOpen(null)} onChanged={() => void list.reload()} />}
    </>
  );
}

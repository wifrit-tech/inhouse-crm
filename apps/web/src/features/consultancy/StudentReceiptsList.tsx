"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, Eye, Files, XCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText, momentDay } from "@/features/batches/types";
import { money } from "@/features/payments/registration/registration-payment";
import { useLayout } from "@/features/layouts/useLayout";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { ReceiptReviewModal } from "./ReceiptReviewModal";
import { RECEIPT_STATUS, receiptsApi, type ReceiptSummary, type StudentReceipt } from "./receipts";
import { StatusCards } from "./StatusCards";

const SEARCH_DELAY_MS = 350;
const small = "block text-xs text-ink-secondary";

const COLUMNS: Column<StudentReceipt>[] = [
  { key: "submittedAt", header: "Sent On", className: "whitespace-nowrap", render: (r) => formatDateTime(r.submittedAt) },
  { key: "student", header: "Student", render: (r) => <><span className="font-medium">{r.fullName}</span><span className={`${small} font-mono`}>{r.registrationId}</span>{r.isCancelled && <Badge tone="rose">Cancelled</Badge>}</> },
  { key: "amount", header: "Amount", className: "whitespace-nowrap tabular-nums", render: (r) => <><span className="font-medium">{money(r.verifiedAmount ?? r.amount)}</span>{r.verifiedAmount !== null && r.verifiedAmount !== r.amount && <span className={small}>Student entered {money(r.amount)}</span>}</> },
  { key: "utr", header: "UTR", render: (r) => <span className="block min-w-32 break-all font-mono text-xs">{r.utr ?? "—"}</span> },
  { key: "paidOn", header: "Paid On", className: "whitespace-nowrap", render: (r) => calendarDay(r.paidOn) },
  { key: "paidTo", header: "Paid To", render: (r) => r.paidTo ?? "Not given" },
  { key: "counsellor", header: "Counsellor", render: (r) => r.counsellor ?? "—" },
  { key: "status", header: "Status", render: (r) => <><Badge tone={RECEIPT_STATUS[r.status].tone}>{RECEIPT_STATUS[r.status].label}</Badge>{r.decidedAt && <span className={`${small} mt-1`}>{r.decidedBy ?? "—"}, {momentDay(r.decidedAt)}</span>}</> },
];

/** Every receipt that a student sent without the payment gateway. Pending ones are shown first. */
export function StudentReceiptsList() {
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("PENDING");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [rows, setRows] = useState<StudentReceipt[]>([]);
  const [listLayout, setListLayout] = useState<unknown>();
  const { arrange, bar: previewBar } = useLayout("student-receipts", listLayout);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<ReceiptSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);

  // The list waits until typing pauses, so a search does not send one request per letter.
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(typed.trim()); setPage(1); }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    const words = search ? { search } : {};
    try {
      const [list, totals] = await Promise.all([receiptsApi.list({ ...words, ...(status ? { status } : {}), page, pageSize }), receiptsApi.summary(words)]);
      if (!run.isCurrent()) return;
      const { items, meta } = unwrapList<StudentReceipt>(list), count = Number(meta?.total ?? items.length);
      setRows(items);
      setListLayout(meta?.layout);
      setTotal(count);
      setSummary(unwrapData<ReceiptSummary>(totals));
      // The last row of the last page may have been decided.
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(count / pageSize))));
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the receipts", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [page, pageSize, search, status, toast]);
  const reload = useLiveData(load);

  const columns = useMemo<Column<StudentReceipt>[]>(() => [
    ...COLUMNS,
    { key: "actions", header: "Receipt", render: (r) => <Button size="sm" variant="secondary" aria-label={`Open the receipt of ${r.fullName} for ${money(r.amount)}`} icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setOpenId(r.id)}>{r.status === "PENDING" ? "Check" : "View"}</Button> },
  ], []);
  const card = (part: { count: number; amount: number } | undefined) => ({ value: part?.count, hint: part && money(part.amount) });
  const all = summary && { count: summary.pending.count + summary.verified.count + summary.rejected.count, amount: summary.pending.amount + summary.verified.amount + summary.rejected.amount };

  return (
    <>
      {previewBar}
      <PageHeader title="Student Receipts" subtitle="Receipts that students sent for money paid without the payment gateway. A receipt counts as paid only after it is verified." />
      <StatusCards
        className="sm:grid-cols-2 lg:grid-cols-4"
        chosen={status}
        onChoose={(next) => { setStatus(next); setPage(1); }}
        cards={[
          { label: "Pending", feeStatus: "PENDING", ...card(summary?.pending), tone: "amber", icon: <Clock className="h-4 w-4" /> },
          { label: "Verified", feeStatus: "VERIFIED", ...card(summary?.verified), tone: "emerald", icon: <CheckCircle2 className="h-4 w-4" /> },
          { label: "Rejected", feeStatus: "REJECTED", ...card(summary?.rejected), tone: "rose", icon: <XCircle className="h-4 w-4" /> },
          { label: "All Receipts", feeStatus: "", ...card(all ?? undefined), tone: "indigo", icon: <Files className="h-4 w-4" /> },
        ]}
      />
      <div className="mb-4 max-w-md"><Input label="Search" aria-label="Search" placeholder="Student name, student ID, mobile or UTR" maxLength={100} value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      <DataTable
        columns={arrange(columns)}
        rows={rows}
        rowKey={({ id }) => id}
        loading={loading}
        emptyTitle={status === "PENDING" && !search ? "No receipts are waiting" : "No receipts found"}
        emptyDescription={status === "PENDING" && !search ? "New receipts appear here on their own." : "Change the search or choose another card."}
      />
      <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
      {openId && <ReceiptReviewModal key={openId} receiptId={openId} onClose={() => setOpenId(null)} onChanged={() => void reload()} />}
    </>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, Eye, HandCoins, PiggyBank } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText, momentDay } from "@/features/batches/types";
import { money } from "@/features/payments/registration/registration-payment";
import { useLayout } from "@/features/layouts/useLayout";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { RefundCaseModal } from "./RefundCaseModal";
import { REFUND_STATUS, refundsApi, type RefundRow, type RefundSummary } from "./refunds";
import { StatusCards } from "./StatusCards";

const SEARCH_DELAY_MS = 350;
const MONEY = "whitespace-nowrap tabular-nums";
const small = "block text-xs text-ink-secondary";
const due = (value: number | null) => (value === null ? "—" : value < 0 ? `${money(-value)} above the fee` : money(value));

const COLUMNS: Column<RefundRow>[] = [
  { key: "student", header: "Student", render: (r) => <><span className="font-medium">{r.fullName}</span><span className={`${small} font-mono`}>{r.registrationId}</span><span className={small}>{r.counsellor ?? "No counsellor"}</span></> },
  { key: "totalFee", header: "Total Fee", className: MONEY, render: (r) => (r.totalFee === null ? "Not added" : money(r.totalFee)) },
  { key: "paid", header: "Registration Paid", className: MONEY, render: (r) => money(r.registrationReceived) },
  { key: "amount", header: "Extra Amount", className: MONEY, render: (r) => <><span className="font-semibold">{money(r.amount)}</span>{r.addedSince !== null && <span className={small}>{money(r.addedSince)} more arrived later</span>}</> },
  { key: "dueNow", header: "Due Now", className: MONEY, render: (r) => due(r.dueNow) },
  { key: "dueAfter", header: "Due After Refund", className: MONEY, render: (r) => due(r.dueAfterRefund) },
  { key: "status", header: "Status", render: (r) => <><Badge tone={REFUND_STATUS[r.status].tone}>{REFUND_STATUS[r.status].label}</Badge>{r.notePending && <span className={`${small} mt-1`}>Accounts note pending</span>}{(r.recordedAt ?? r.decidedAt) && <span className={`${small} mt-1`}>{momentDay((r.recordedAt ?? r.decidedAt)!)}</span>}</> },
];

/** Registration money above the fee. The list is calculated live, so nobody adds a student here. */
export function RefundsList() {
  const toast = useToast(), { isOrgAdmin } = useRefundRole();
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [rows, setRows] = useState<RefundRow[]>([]);
  const [listLayout, setListLayout] = useState<unknown>();
  const { arrange, bar: previewBar } = useLayout("refunds", listLayout);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<RefundSummary | null>(null);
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
      const [list, totals] = await Promise.all([refundsApi.list({ ...words, ...(status ? { status } : {}), page, pageSize }), refundsApi.summary(words)]);
      if (!run.isCurrent()) return;
      const { items, meta } = unwrapList<RefundRow>(list), count = Number(meta?.total ?? items.length);
      setRows(items);
      setListLayout(meta?.layout);
      setTotal(count);
      setSummary(unwrapData<RefundSummary>(totals));
      // The last row of the last page may have moved to another status.
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(count / pageSize))));
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the refunds", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [page, pageSize, search, status, toast]);
  const reload = useLiveData(load);

  const columns = useMemo<Column<RefundRow>[]>(() => {
    const isMyTurn = (r: RefundRow) => (isOrgAdmin ? r.status === "PENDING_DECISION" : r.status === "APPROVED" || r.notePending);
    return [
      ...COLUMNS,
      { key: "actions", header: "Action", render: (r) => <Button size="sm" variant={isMyTurn(r) ? "primary" : "secondary"} aria-label={`Open the extra amount of ${r.fullName}, ${money(r.amount)}`} icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setOpenId(r.studentId)}>{!isMyTurn(r) ? "View" : isOrgAdmin ? "Decide" : "Record"}</Button> },
    ];
  }, [isOrgAdmin]);
  const card = (part: { count: number; amount: number } | undefined) => ({ value: part?.count, hint: part && money(part.amount) });
  // A second click on the chosen card shows everything again.
  const choose = (next: string) => { setStatus((current) => (current === next ? "" : next)); setPage(1); };

  return (
    <>
      {previewBar}
      <PageHeader title="Refunds" subtitle="Students who paid more than the registration fee. The Organization Admin decides what happens to the extra amount, then Accounts records it." />
      <StatusCards
        className="sm:grid-cols-2 lg:grid-cols-4"
        chosen={status}
        onChoose={choose}
        cards={[
          { label: "Pending Decision", feeStatus: "PENDING_DECISION", ...card(summary?.pendingDecision), tone: "amber", icon: <Clock className="h-4 w-4" /> },
          { label: "Approved for Refund", feeStatus: "APPROVED", ...card(summary?.approved), tone: "indigo", icon: <HandCoins className="h-4 w-4" /> },
          { label: "Refunded", feeStatus: "REFUNDED", ...card(summary?.refunded), tone: "emerald", icon: <CheckCircle2 className="h-4 w-4" /> },
          { label: "Kept/Adjusted", feeStatus: "KEPT", ...card(summary?.kept), tone: "indigo", icon: <PiggyBank className="h-4 w-4" /> },
        ]}
      />
      <div className="mb-4 max-w-md"><Input label="Search" aria-label="Search" placeholder="Student name, student ID or mobile" maxLength={100} value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      <DataTable
        columns={arrange(columns)}
        rows={rows}
        rowKey={({ key }) => key}
        loading={loading}
        emptyTitle={status || search ? "Nothing found" : "No student has paid extra"}
        emptyDescription={status || search ? "Change the search, or click the chosen card again to see everything." : "A student appears here when more than the registration fee is received."}
      />
      <Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
      {openId && <RefundCaseModal key={openId} studentId={openId} onClose={() => setOpenId(null)} onChanged={() => void reload()} />}
    </>
  );
}

const useRefundRole = () => {
  const { session } = useAuth();
  return { isOrgAdmin: session?.user.role.toUpperCase() === "CRM_ORGANIZATION_ADMIN" };
};

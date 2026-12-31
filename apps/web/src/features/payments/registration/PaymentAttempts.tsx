"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { formatDateTime } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { ATTEMPT_STATUS, money, receivingApi, type AttemptStatus, type PaymentAttemptList, type PaymentAttemptRow } from "./registration-payment";

const EMPTY = { search: "", status: "", accountId: "", from: "", to: "" };
const REVIEW_REASONS: Record<string, string> = {
  AMOUNT_MISMATCH: "The amount or order did not match.",
  REGISTRATION_CANCELLED: "The registration was cancelled.",
  ABOVE_REGISTRATION_FEE: "The registration fee was already covered.",
};

const columns: Column<PaymentAttemptRow>[] = [
  { key: "createdAt", header: "Date and Time", className: "whitespace-nowrap", render: ({ createdAt }) => formatDateTime(createdAt) },
  { key: "student", header: "Student", render: ({ student }) => <><span className="font-medium">{student.fullName}</span><span className="block text-xs text-ink-secondary">{student.registrationId}</span></> },
  { key: "amount", header: "Amount", className: "whitespace-nowrap tabular-nums", render: ({ amount }) => money(amount) },
  { key: "account", header: "Account", render: ({ account }) => account.name },
  { key: "status", header: "Status", render: ({ status }) => <Badge tone={ATTEMPT_STATUS[status].tone}>{ATTEMPT_STATUS[status].label}</Badge> },
  { key: "reason", header: "Reason", render: ({ failReason, reviewReason }) => <span className="block max-w-64 break-words text-xs">{(reviewReason && `${REVIEW_REASONS[reviewReason] ?? reviewReason} Check it in Razorpay.`) || failReason || "—"}</span> },
  { key: "reference", header: "Reference / UTR", render: ({ reference }) => <span className="break-all font-mono text-xs">{reference ?? "—"}</span> },
];

/** Every try to pay the registration fee, also the ones that failed. */
export function PaymentAttempts() {
  const toast = useToast();
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState<PaymentAttemptList | null>(null);
  const [loading, setLoading] = useState(true);
  const set = useCallback((key: keyof typeof EMPTY, value: string) => {
    setFilters((current) => (current[key] === value ? current : { ...current, [key]: value }));
    setPage(1);
  }, []);
  // Searching waits until the user stops typing.
  useEffect(() => {
    const timer = setTimeout(() => set("search", search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search, set]);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const next = await receivingApi.attempts({ ...filters, page, pageSize });
      if (run.isCurrent()) setData(next);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the payments", error instanceof Error ? error.message : "Please try again.");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [filters, page, pageSize, toast]);
  useLiveData(load);

  return (
    <div className="space-y-4">
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Input label="Search" aria-label="Search" placeholder="Student, mobile, UTR…" value={search} onChange={(event) => setSearch(event.target.value)} />
        <Select label="Status" aria-label="Status" placeholder="All" value={filters.status} options={Object.entries(ATTEMPT_STATUS).map(([value, { label }]) => ({ value, label }))} onChange={(event) => set("status", event.target.value)} />
        <Select label="Account" aria-label="Account" placeholder="All" value={filters.accountId} options={(data?.accounts ?? []).map(({ id, name }) => ({ value: id, label: name }))} onChange={(event) => set("accountId", event.target.value)} />
        <Input label="From" aria-label="From" type="date" value={filters.from} onChange={(event) => set("from", event.target.value)} />
        <Input label="To" aria-label="To" type="date" value={filters.to} onChange={(event) => set("to", event.target.value)} />
        <Button variant="secondary" onClick={() => { setSearch(""); setFilters(EMPTY); setPage(1); }}>Clear</Button>
      </div>
      {data && data.totals.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {(Object.keys(ATTEMPT_STATUS) as AttemptStatus[]).flatMap((status) => {
            const total = data.totals.find((item) => item.status === status);
            return total ? [<Badge key={status} tone={ATTEMPT_STATUS[status].tone}>{ATTEMPT_STATUS[status].label}: {total.count} · {money(total.amount)}</Badge>] : [];
          })}
        </div>
      )}
      <DataTable columns={columns} rows={data?.attempts ?? []} rowKey={({ id }) => id} loading={loading} emptyTitle="No payments found" emptyDescription="Every try to pay the registration fee is listed here." />
      <Pagination page={page} pageSize={pageSize} total={data?.total ?? 0} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
    </div>
  );
}

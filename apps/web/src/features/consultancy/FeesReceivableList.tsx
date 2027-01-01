"use client";

import React, { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, CircleAlert, CircleCheck, IndianRupee, Info, Landmark, Users } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { useLayout } from "@/features/layouts/useLayout";
import { calendarDay } from "@/features/batches/types";
import { canUseConsultancy } from "@/lib/nav-access";
import { personColumns, text } from "./columns";
import { LedgersModal } from "./LedgersModal";
import { StatusCards } from "./StatusCards";
import { AppliedFilters, StudentFilters } from "./StudentFilters";
import { StudentInfoModal } from "./StudentInfoModal";
import { consultancyApi, RECEIVABLE_STATUS, rupees, type Receivable, type ReceivableSummary } from "./types";
import { useConsultancyList } from "./useConsultancyList";

const STATUS = { label: "Status", options: RECEIVABLE_STATUS };
const MONEY = "whitespace-nowrap tabular-nums";

/** Active students whose total fee was added, with what they paid and still owe. */
export function FeesReceivableList() {
  const auth = useAuth(), router = useRouter();
  const canCollect = canUseConsultancy(auth, "consultancy:collect");
  const canSeeStatement = canUseConsultancy(auth, "consultancy:statement");
  const { draft, setDraft, applied, apply, reference, summary, list, exportConditions } =
    useConsultancyList<Receivable, ReceivableSummary>(consultancyApi.receivables, consultancyApi.receivableSummary);
  const { arrange, bar: previewBar } = useLayout("fees-receivable", list.layout);
  /** What this user switched off. A column the layout hides is not in `columns` at all. */
  const [switchedOff, setHidden] = useState<string[]>([]);
  const [shown, setShown] = useState<Receivable | null>(null);
  const close = useCallback(() => setShown(null), []);
  const [managing, setManaging] = useState(false);
  const closeLedgers = useCallback(() => setManaging(false), []);

  const columns = arrange<BatchColumn<Receivable>>([
    numberColumn(list.page, list.pageSize),
    personColumns.branch,
    personColumns.counsellor,
    { ...personColumns.source, header: "Source" },
    personColumns.leadId,
    {
      ...personColumns.fullName,
      render: (r) => (
        <span className="inline-flex items-center gap-1.5 font-medium">
          {r.fullName}
          <button
            type="button"
            title="Student details"
            aria-label={`Details of ${r.fullName}`}
            onClick={() => setShown(r)}
            className="rounded-full text-ink-muted hover:text-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
          >
            <Info className="h-4 w-4" />
          </button>
        </span>
      ),
    },
    personColumns.phone,
    { key: "firstPaymentOn", header: "First Payment Date", sortKey: "firstPaymentOn", className: "whitespace-nowrap", render: (r) => calendarDay(r.firstPaymentOn) },
    personColumns.country,
    { key: "firstCollege", header: "1st College", sortKey: "firstCollege", render: (r) => text(r.firstCollege) },
    { key: "secondCollege", header: "2nd College", sortKey: "secondCollege", render: (r) => text(r.secondCollege) },
    { key: "totalFee", header: "Total Fees", sortKey: "totalFee", className: MONEY, render: (r) => rupees(r.totalFee) },
    {
      key: "paid",
      header: "Paid",
      sortKey: "paid",
      className: MONEY,
      // Without the concession, the amounts of a row would not add up.
      exportKeys: ["paid", "concession"],
      render: (r) => (
        <>
          {rupees(r.paid)}
          {Number(r.concession) > 0 && <span className="block text-xs text-ink-muted">+ {rupees(r.concession)} concession</span>}
        </>
      ),
    },
    { key: "dues", header: "Dues", sortKey: "dues", className: MONEY, render: (r) => rupees(r.dues) },
    { key: "feeStatus", header: "Status", sortKey: "feeStatus", render: (r) => <Badge tone={RECEIVABLE_STATUS[r.feeStatus].tone}>{RECEIVABLE_STATUS[r.feeStatus].label}</Badge> },
    ...(canCollect || canSeeStatement
      ? [{
          key: "actions",
          header: "Actions",
          fixed: true,
          render: (r: Receivable) => (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              {canCollect && <Button size="sm" variant="soft" disabled={r.feeStatus === "PAID"} title={r.feeStatus === "PAID" ? "Nothing is due" : `Add a payment of ${r.fullName}`} icon={<IndianRupee className="h-3.5 w-3.5" />} onClick={() => router.push(`/consultancy/receivables/collect/${r.studentId}`)}>Cons Fee</Button>}
              {canSeeStatement && <Button size="sm" variant="secondary" title="Statement" aria-label={`Statement of ${r.fullName}`} icon={<CalendarDays className="h-3.5 w-3.5" />} onClick={() => router.push(`/consultancy/receivables/statement/${r.studentId}`)} />}
            </div>
          ),
        }]
      : []),
  ]);
  const hidden = switchedOff.filter((key) => columns.some((column) => column.key === key));

  return (
    <>
      {previewBar}
      <PageHeader
        title="Consultancy Fees Receivable"
        subtitle="Active students whose total consultancy fee was added. Paid includes the registration fee."
        actions={canUseConsultancy(auth, "consultancy:manage-ledgers") && <Button variant="secondary" icon={<Landmark className="h-4 w-4" />} onClick={() => setManaging(true)}>Manage Ledgers</Button>}
      />
      <StudentFilters values={draft} onChange={setDraft} onApply={apply} reference={reference} status={STATUS} />
      <StatusCards
        className="sm:grid-cols-3"
        chosen={applied.feeStatus}
        onChoose={(feeStatus) => apply({ ...applied, feeStatus })}
        cards={[
          { label: "Total Students", feeStatus: "", value: summary?.total, hint: summary ? `${rupees(summary.totalFees)} total fees` : undefined, tone: "indigo", icon: <Users className="h-4 w-4" /> },
          { label: "Paid", feeStatus: "PAID", value: summary?.paid, hint: summary ? `${rupees(summary.receivedAmount)} received from all students` : undefined, tone: "emerald", icon: <CircleCheck className="h-4 w-4" /> },
          { label: "Dues", feeStatus: "DUES", value: summary?.dues, hint: summary ? `${rupees(summary.duesAmount)} still due` : undefined, tone: "rose", icon: <CircleAlert className="h-4 w-4" /> },
        ]}
      />
      <AppliedFilters values={applied} reference={reference} status={STATUS} />
      <BatchTableToolbar
        exportFile={{ name: "consultancy-fees-receivable", path: consultancyApi.receivableExportPath }}
        columns={columns}
        hidden={hidden}
        onHidden={setHidden}
        conditions={exportConditions}
        total={list.total}
        canExport={canUseConsultancy(auth, "consultancy:export")}
      />
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle="No students found"
        emptyDescription="Add a student's total fee on the Student Consultancy List, or change the filters."
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
      {managing && <LedgersModal onClose={closeLedgers} />}
      {shown && <StudentInfoModal student={shown} onClose={close} />}
    </>
  );
}

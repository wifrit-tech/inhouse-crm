"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, CircleOff, IndianRupee, UserX } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { useLayout } from "@/features/layouts/useLayout";
import { momentDay } from "@/features/batches/types";
import { cn } from "@/lib/cn";
import { canUseConsultancy } from "@/lib/nav-access";
import { personColumns, text } from "./columns";
import { StatusCards } from "./StatusCards";
import { AppliedFilters, StudentFilters } from "./StudentFilters";
import { CANCELLED_STATUS, consultancyApi, rupees, type CancelledStudent, type CancelledSummary } from "./types";
import { useConsultancyList } from "./useConsultancyList";

const STATUS = { label: "Payment", options: CANCELLED_STATUS };
const MONEY = "whitespace-nowrap tabular-nums";
const COLUMNS: BatchColumn<CancelledStudent>[] = [
  { key: "cancelledAt", header: "Cancel Date", sortKey: "cancelledAt", className: "whitespace-nowrap", render: (r) => momentDay(r.cancelledAt) },
  personColumns.registrationId,
  personColumns.fullName,
  { key: "cancelReason", header: "Reason", render: (r) => <span title={r.cancelReason} className="line-clamp-3 min-w-40 max-w-64 break-words">{r.cancelReason}</span> },
  { key: "cancelledBy", header: "Cancelled By", sortKey: "cancelledBy", render: (r) => text(r.cancelledBy) },
  { key: "totalFee", header: "Total Fee", sortKey: "totalFee", className: MONEY, render: (r) => rupees(r.totalFee) },
  { key: "paid", header: "Amount Paid", sortKey: "paid", className: MONEY, render: (r) => rupees(r.paid) },
  { key: "concession", header: "Concession", sortKey: "concession", className: MONEY, render: (r) => rupees(r.concession) },
  { key: "dues", header: "Dues", sortKey: "dues", className: MONEY, render: (r) => rupees(r.dues) },
];
const MORE_COLUMNS: BatchColumn<CancelledStudent>[] = [personColumns.phone, personColumns.registeredAt, personColumns.fatherName, personColumns.counsellor, personColumns.branch, personColumns.country];

/** Every student cancelled after registration, with what they had paid. */
export function CancelledStudentsList() {
  const auth = useAuth(), router = useRouter();
  const { draft, setDraft, applied, apply, reference, summary, list, exportConditions } =
    useConsultancyList<CancelledStudent, CancelledSummary>(consultancyApi.cancelled, consultancyApi.cancelledSummary);
  const { arrange, bar: previewBar } = useLayout("cancelled-students", list.layout);
  /** What this user switched off. A column the layout hides is not in `columns` at all. */
  const [switchedOff, setHidden] = useState<string[]>([]);

  const columns = arrange<BatchColumn<CancelledStudent>>([
    numberColumn(list.page, list.pageSize),
    ...COLUMNS,
    ...(canUseConsultancy(auth, "consultancy:statement")
      ? [{
          key: "actions",
          header: "Statement",
          fixed: true,
          render: (r: CancelledStudent) => <Button size="sm" variant="secondary" title="Statement and receipts" aria-label={`Statement of ${r.fullName}`} icon={<CalendarDays className="h-3.5 w-3.5" />} onClick={() => router.push(`/consultancy/cancelled/statement/${r.studentId}`)} />,
        }]
      : []),
    ...MORE_COLUMNS,
  ]);
  const hidden = switchedOff.filter((key) => columns.some((column) => column.key === key));

  return (
    <>
      {previewBar}
      <PageHeader title="Cancelled Students" subtitle="Students cancelled after registration, with the amounts at that time. Payments stay on record, and no more fees can be collected." />
      <StudentFilters values={draft} onChange={setDraft} onApply={apply} reference={reference} status={STATUS} />
      <StatusCards
        className="sm:grid-cols-3"
        chosen={applied.feeStatus}
        onChoose={(feeStatus) => apply({ ...applied, feeStatus })}
        cards={[
          { label: "Total Cancelled", feeStatus: "", value: summary?.total, hint: summary ? `${rupees(summary.duesAmount)} was still due` : undefined, tone: "indigo", icon: <UserX className="h-4 w-4" /> },
          { label: CANCELLED_STATUS.PAID.label, feeStatus: "PAID", value: summary?.paid, hint: summary ? `${rupees(summary.receivedAmount)} received` : undefined, tone: "amber", icon: <IndianRupee className="h-4 w-4" /> },
          { label: CANCELLED_STATUS.UNPAID.label, feeStatus: "UNPAID", value: summary?.unpaid, hint: summary ? "No payment on record" : undefined, tone: "rose", icon: <CircleOff className="h-4 w-4" /> },
        ]}
      />
      <AppliedFilters values={applied} reference={reference} status={STATUS} />
      <BatchTableToolbar
        exportFile={{ name: "cancelled-students", path: consultancyApi.cancelledExportPath }}
        columns={columns}
        hidden={hidden}
        onHidden={setHidden}
        conditions={exportConditions}
        total={list.total}
        canExport={canUseConsultancy(auth, "consultancy:export")}
      />
      <DataTable
        // Narrow cells, so that the amounts and the Statement button fit on a laptop screen without scrolling.
        columns={columns.filter(({ key }) => !hidden.includes(key)).map((column) => ({ ...column, className: cn("px-2", column.className) }))}
        rows={list.rows}
        rowKey={({ studentId }) => studentId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle="No cancelled students found"
        emptyDescription="Change the filters and try again."
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
    </>
  );
}

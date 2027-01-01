"use client";

import React, { useCallback, useState } from "react";
import { CircleCheck, Clock, IndianRupee, MessageSquareText, Users, XCircle } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { useLayout } from "@/features/layouts/useLayout";
import { canUseConsultancy } from "@/lib/nav-access";
import { personColumns, text } from "./columns";
import { FeeModal } from "./FeeModal";
import { RemarksModal } from "./RemarksModal";
import { StatusCards } from "./StatusCards";
import { AppliedFilters, StudentFilters } from "./StudentFilters";
import { consultancyApi, FEE_STATUS, rupees, type ConsultancyStudent, type StudentSummary } from "./types";
import { useConsultancyList } from "./useConsultancyList";

const STATUS = { label: "Fee Status", options: FEE_STATUS };
const COLUMNS: BatchColumn<ConsultancyStudent>[] = [
  ...Object.values(personColumns),
  { key: "college", header: "University/College", sortKey: "college", render: (r) => text(r.college) },
  { key: "totalFee", header: "Total Fee", sortKey: "totalFee", className: "whitespace-nowrap tabular-nums", render: (r) => rupees(r.totalFee) },
  { key: "feeStatus", header: "Status", sortKey: "feeStatus", className: "whitespace-nowrap", render: (r) => <Badge tone={FEE_STATUS[r.feeStatus].tone}>{FEE_STATUS[r.feeStatus].label}</Badge> },
];

/** Every registered student, with the total consultancy fee. */
export function StudentConsultancyList() {
  const auth = useAuth();
  const canEditFee = canUseConsultancy(auth, "consultancy:edit-fee");
  const canRemark = canUseConsultancy(auth, "consultancy:remarks");
  const { draft, setDraft, applied, apply, reference, summary, reloadSummary, list, exportConditions } =
    useConsultancyList<ConsultancyStudent, StudentSummary>(consultancyApi.students, consultancyApi.studentSummary);
  const { arrange, bar: previewBar } = useLayout("student-consultancy", list.layout);
  /** What this user switched off. A column the layout hides is not in `columns` at all. */
  const [switchedOff, setHidden] = useState<string[]>([]);
  const [popup, setPopup] = useState<{ kind: "fee" | "remarks"; student: ConsultancyStudent } | null>(null);

  const close = useCallback(() => setPopup(null), []);

  const columns = arrange<BatchColumn<ConsultancyStudent>>([
    numberColumn(list.page, list.pageSize),
    ...COLUMNS,
    ...(canEditFee || canRemark
      ? [{
          key: "actions",
          header: "Actions",
          fixed: true,
          render: (student: ConsultancyStudent) => (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              {canEditFee && student.feeStatus !== "CANCELLED" && (
                <Button size="sm" variant="soft" icon={<IndianRupee className="h-3.5 w-3.5" />} onClick={() => setPopup({ kind: "fee", student })}>
                  {student.totalFee ? "Edit Fee" : "Add Fee"}
                </Button>
              )}
              {canRemark && (
                <Button size="sm" variant="secondary" title="Remarks" aria-label={`Remarks for ${student.fullName}`} icon={<MessageSquareText className="h-3.5 w-3.5" />} onClick={() => setPopup({ kind: "remarks", student })}>
                  {student.remarkCount || null}
                </Button>
              )}
            </div>
          ),
        }]
      : []),
  ]);
  const hidden = switchedOff.filter((key) => columns.some((column) => column.key === key));

  return (
    <>
      {previewBar}
      <PageHeader title="All Student Consultancy List" subtitle="Every registered student. Add or change the total consultancy fee here." />
      <StudentFilters values={draft} onChange={setDraft} onApply={apply} reference={reference} status={STATUS} />
      <StatusCards
        className="grid-cols-2 xl:grid-cols-4"
        chosen={applied.feeStatus}
        onChoose={(feeStatus) => apply({ ...applied, feeStatus })}
        cards={[
          { label: "Total Students", feeStatus: "", value: summary?.total, tone: "indigo", icon: <Users className="h-4 w-4" /> },
          { label: "Cons Fee Added", feeStatus: "ADDED", value: summary?.added, tone: "emerald", icon: <CircleCheck className="h-4 w-4" /> },
          { label: "Cons Fee Pending", feeStatus: "PENDING", value: summary?.pending, tone: "amber", icon: <Clock className="h-4 w-4" /> },
          { label: "Cancelled", feeStatus: "CANCELLED", value: summary?.cancelled, tone: "rose", icon: <XCircle className="h-4 w-4" /> },
        ]}
      />
      <AppliedFilters values={applied} reference={reference} status={STATUS} />
      <BatchTableToolbar
        exportFile={{ name: "student-consultancy-list", path: consultancyApi.studentExportPath }}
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
        emptyDescription="Change the filters and try again."
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
      {popup?.kind === "fee" && (
        <FeeModal
          student={popup.student}
          onClose={close}
          onSaved={() => {
            close();
            void list.reload();
            void reloadSummary();
          }}
        />
      )}
      {popup?.kind === "remarks" && <RemarksModal student={popup.student} onClose={close} onAdded={() => void list.reload()} />}
    </>
  );
}

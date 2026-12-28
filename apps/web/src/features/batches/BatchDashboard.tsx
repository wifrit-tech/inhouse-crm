"use client";

import React, { useCallback, useState } from "react";
import { History, Pencil, PlaneLanding, PlaneTakeoff, Plus, ShieldCheck, Trash2, UserCheck, Users, UsersRound } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { KpiCard } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { canUseBatches, isOrgAdmin } from "@/lib/nav-access";
import type { BatchRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { BatchFilters } from "./BatchFilters";
import { BatchFormModal } from "./BatchFormModal";
import { BatchHistoryModal } from "./BatchHistoryModal";
import { BatchPermissionsModal } from "./BatchPermissionsModal";
import { BatchTableToolbar, type BatchColumn } from "./BatchTableToolbar";
import { batchColumns, numberColumn } from "./columns";
import { ConfirmModal } from "./ConfirmModal";
import { useBatchList, useBatchReference } from "./hooks";
import { ManageStudentsModal } from "./ManageStudentsModal";
import { batchLabel, EMPTY_FILTERS, errorText, type BatchSummary, type FilterValues } from "./types";

type Popup = { kind: "create" | "permissions" } | { kind: "edit" | "delete" | "history" | "students"; batch: BatchRecord };

const CARDS: Array<{ key: keyof BatchSummary; label: string; filter: Partial<FilterValues>; tone: "indigo" | "emerald" | "rose" | "amber" | "sky"; icon: React.ReactNode }> = [
  { key: "totalBatches", label: "Total Batches", filter: {}, tone: "indigo", icon: <UsersRound className="h-4 w-4" /> },
  { key: "fly", label: "Fly", filter: { flyStatus: "FLY" }, tone: "emerald", icon: <PlaneTakeoff className="h-4 w-4" /> },
  { key: "notFly", label: "Not Fly", filter: { flyStatus: "NOT_FLY" }, tone: "rose", icon: <PlaneLanding className="h-4 w-4" /> },
  { key: "assignedStudents", label: "Assigned Students", filter: { withStudents: "ASSIGNED" }, tone: "amber", icon: <Users className="h-4 w-4" /> },
  { key: "finalStudents", label: "Final Students", filter: { withStudents: "FINAL" }, tone: "sky", icon: <UserCheck className="h-4 w-4" /> },
];

export function BatchDashboard() {
  const toast = useToast();
  const auth = useAuth();
  const isAdmin = isOrgAdmin(auth.session);
  const allowed = (permission: string) => canUseBatches(auth, permission);
  const { reference, reload: reloadReference } = useBatchReference();
  const list = useBatchList<BatchRecord>(batchesApi.list);
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadSummary = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<BatchSummary>(await batchesApi.summary());
      if (run.isCurrent()) setSummary(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the totals", errorText(error));
    }
  }, [toast]);
  const reloadSummary = useLiveData(loadSummary);

  const refresh = () => {
    void list.reload();
    void reloadSummary();
    void reloadReference();
  };
  const close = useCallback(() => setPopup(null), []);

  const remove = async (batch: BatchRecord) => {
    setDeleting(true);
    try {
      await batchesApi.remove(batch.id);
      toast.success("Batch deleted");
      close();
    } catch (error) {
      toast.error("Batch was not deleted", errorText(error));
    } finally {
      setDeleting(false);
      refresh();
    }
  };

  const canManageStudents = allowed("batches:add-students") || allowed("batches:remove-students");
  const columns: BatchColumn<BatchRecord>[] = [
    numberColumn(list.page, list.pageSize),
    ...batchColumns,
    {
      key: "actions",
      header: "Action",
      fixed: true,
      render: (batch) => (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <Button size="sm" variant="soft" icon={<Users className="h-3.5 w-3.5" />} onClick={() => setPopup({ kind: "students", batch })}>
            {canManageStudents ? "Add / Remove Students" : "View Students"}
          </Button>
          {allowed("batches:edit") && <Button size="sm" variant="secondary" title="Edit batch" aria-label={`Edit ${batchLabel(batch)}`} icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setPopup({ kind: "edit", batch })} />}
          <Button size="sm" variant="secondary" title="History" aria-label={`History of ${batchLabel(batch)}`} icon={<History className="h-3.5 w-3.5" />} onClick={() => setPopup({ kind: "history", batch })} />
          {allowed("batches:delete") && <Button size="sm" variant="danger" title="Delete batch" aria-label={`Delete ${batchLabel(batch)}`} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setPopup({ kind: "delete", batch })} />}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Batch Dashboard"
        subtitle="Groups of students who travel together."
        actions={
          <>
            {isAdmin && <Button variant="secondary" icon={<ShieldCheck className="h-4 w-4" />} onClick={() => setPopup({ kind: "permissions" })}>Permissions</Button>}
            {allowed("batches:create") && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setPopup({ kind: "create" })}>Create Batch</Button>}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {CARDS.map(({ key, label, filter, tone, icon }) => {
          const active = list.filters.flyStatus === (filter.flyStatus ?? "") && list.filters.withStudents === (filter.withStudents ?? "");
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => list.setFilters(key === "totalBatches" ? EMPTY_FILTERS : { ...list.filters, flyStatus: "", withStudents: "", ...filter })}
              className={cn("rounded-card text-left transition focus:outline-none focus:ring-2 focus:ring-brand/25", active && "ring-2 ring-brand/40")}
            >
              <KpiCard label={label} value={summary?.[key] ?? "—"} tone={tone} icon={icon} />
            </button>
          );
        })}
      </div>

      <BatchFilters list="batches" values={list.filters} onChange={list.setFilters} reference={reference} />
      <BatchTableToolbar list="batches" columns={columns} hidden={hidden} onHidden={setHidden} conditions={list.conditions} total={list.total} canExport={allowed("batches:export")} />
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key))}
        rows={list.rows}
        rowKey={({ id }) => id}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle="No batches found"
        emptyDescription={allowed("batches:create") ? "Change the filters, or create a batch." : "Change the filters and try again."}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />

      {(popup?.kind === "create" || popup?.kind === "edit") && (
        <BatchFormModal
          batch={popup.kind === "edit" ? popup.batch : null}
          reference={reference}
          isAdmin={isAdmin}
          onClose={close}
          onSaved={() => {
            close();
            refresh();
          }}
        />
      )}
      {popup?.kind === "permissions" && <BatchPermissionsModal reference={reference} onClose={close} />}
      {popup?.kind === "history" && <BatchHistoryModal batch={popup.batch} onClose={close} />}
      {popup?.kind === "students" && <ManageStudentsModal batch={popup.batch} reference={reference} onClose={close} onChanged={refresh} />}
      {popup?.kind === "delete" && (
        <ConfirmModal title="Delete batch?" confirmLabel="Delete" busy={deleting} onClose={close} onConfirm={() => void remove(popup.batch)}>
          <p><span className="font-medium text-ink">{batchLabel(popup.batch)}</span> will be deleted. This cannot be undone.</p>
          {popup.batch.studentCount > 0 && <p className="mt-2 text-rose-600">It still has {popup.batch.studentCount} students. Remove them first.</p>}
        </ConfirmModal>
      )}
    </>
  );
}

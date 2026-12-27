"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { orgApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import type { BranchRecord, BranchReferenceData } from "@/lib/types";
import { BranchFormModal, flipDate } from "./BranchFormModal";
import { BranchAreasModal, BranchTeamModal } from "./OrgModals";

type Dialog = { kind: "form" | "team" | "areas" | "deactivate"; branch: BranchRecord | null };
const NO_FILTERS = { search: "", stateId: "", status: "", page: 1 };
const errorText = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");

export function BranchesTab({ canManage, onCount }: { canManage: boolean; onCount: (count: number) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<BranchRecord[]>([]);
  const [reference, setReference] = useState<BranchReferenceData>({ states: [], employees: [], branchTypes: [] });
  const [totalPages, setTotalPages] = useState(1);
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    setLoading(true);
    try {
      const { items, meta } = unwrapList<BranchRecord>(await orgApi.branches(filters));
      if (request !== latestRequest.current) return;
      const pages = Number(meta?.totalPages ?? 1);
      setRows(items);
      setTotalPages(pages);
      if (!filters.search && !filters.stateId && !filters.status) onCount(Number(meta?.total ?? items.length));
      if (filters.page > pages) setFilters((current) => ({ ...current, page: pages }));
    } catch (error) {
      if (request === latestRequest.current) toast.error("Could not load branches", errorText(error));
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [filters, onCount, toast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    orgApi.branchesRef()
      .then((response) => setReference(unwrapData<BranchReferenceData>(response)))
      .catch((error) => toast.error("Could not load the branch form options", errorText(error)));
  }, [toast]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const search = searchText.trim();
      setFilters((current) => (current.search === search ? current : { ...current, search, page: 1 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const setActive = async (branch: BranchRecord, isActive: boolean) => {
    setSaving(true);
    try {
      await orgApi.updateBranch(branch.id, { isActive });
      toast.success(isActive ? "Branch activated" : "Branch deactivated");
      setDialog(null);
      await load();
    } catch (error) {
      toast.error(isActive ? "Could not activate the branch" : "Could not deactivate the branch", errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<BranchRecord>[] = [
    { key: "id", header: "Branch ID", render: (r) => r.branchNumber },
    { key: "title", header: "Title", render: (r) => <span className="font-medium">{r.branchName}</span> },
    { key: "address", header: "Address", render: (r) => r.address || "—" },
    { key: "phone", header: "Phone", render: (r) => r.contactNumber || "—" },
    { key: "state", header: "State", render: (r) => r.state?.name || "—" },
    { key: "opened", header: "Opening Date", render: (r) => flipDate(r.openingDate) || "—" },
    { key: "type", header: "Type", render: (r) => r.branchType?.label || "—" },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.isActive === false ? "INACTIVE" : "ACTIVE"} /> },
  ];
  if (canManage) columns.push({
    key: "actions",
    header: "Action",
    render: (r) => (
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: "form", branch: r })}>Edit</Button>
        <Button size="sm" variant="soft" onClick={() => setDialog({ kind: "team", branch: r })}>Team</Button>
        <Button size="sm" variant="soft" onClick={() => setDialog({ kind: "areas", branch: r })}>Areas</Button>
        {r.isActive === false
          ? <Button size="sm" variant="soft" disabled={saving} onClick={() => void setActive(r, true)}>Activate</Button>
          : <Button size="sm" variant="danger" onClick={() => setDialog({ kind: "deactivate", branch: r })}>Deactivate</Button>}
      </div>
    ),
  });

  const close = useCallback(() => setDialog(null), []);
  const branch = dialog?.branch ?? null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1"><Input label="Search" placeholder="Branch ID, title, address, city or phone" value={searchText} onChange={(e) => setSearchText(e.target.value)} /></div>
        <div className="w-48"><Select label="State" placeholder="All states" value={filters.stateId} onChange={(e) => setFilters((f) => ({ ...f, stateId: e.target.value, page: 1 }))} options={reference.states.map((s) => ({ value: s.id, label: s.name }))} /></div>
        <div className="w-40"><Select label="Status" placeholder="All statuses" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value, page: 1 }))} options={[{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }]} /></div>
        {canManage && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setDialog({ kind: "form", branch: null })}>Add Branch</Button>}
      </div>
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} loading={loading} />
      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>Previous</Button>
          <span className="text-xs text-ink-secondary">Page {filters.page} of {totalPages}</span>
          <Button variant="secondary" size="sm" disabled={filters.page >= totalPages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>Next</Button>
        </div>
      )}

      <BranchFormModal open={dialog?.kind === "form"} branch={branch} reference={reference} onClose={close} onSaved={load} />
      <BranchTeamModal open={dialog?.kind === "team"} branch={branch} employees={reference.employees} onClose={close} onSaved={load} />
      <BranchAreasModal open={dialog?.kind === "areas"} branch={branch} onClose={close} onSaved={load} />
      <Modal
        open={dialog?.kind === "deactivate"}
        onClose={close}
        title="Deactivate Branch"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={close}>Cancel</Button>
            <Button variant="danger" loading={saving} onClick={() => branch && void setActive(branch, false)}>Deactivate</Button>
          </>
        }
      >
        <p className="text-sm text-ink-secondary">{branch?.branchName} will be marked inactive. Its records are kept, and you can activate it again later.</p>
      </Modal>
    </div>
  );
}

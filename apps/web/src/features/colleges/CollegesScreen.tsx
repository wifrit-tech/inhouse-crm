"use client";

import React, { useCallback, useState } from "react";
import { Building2, Handshake, HelpCircle, Landmark, Pencil, Plus, Search, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { KpiCard } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Select } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { ConfirmModal } from "@/features/batches/ConfirmModal";
import { errorText } from "@/features/batches/types";
import { CollegeEmployeesModal } from "@/features/organization/OrgModals";
import { orgApi, studentsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { CollegeRecord, EmployeeRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { CollegeFormModal, type CountryOption } from "./CollegeFormModal";
import { CollegeTypeBadge } from "./CollegeTypeBadge";

type TypeFilter = "" | "SELF" | "OTHER" | "NOT_SET";
type Popup = { kind: "create" } | { kind: "edit" | "employees" | "deactivate"; college: CollegeRecord };

const matchesType = (college: CollegeRecord, type: TypeFilter) => !type || (college.collegeType ?? "NOT_SET") === type;
const CARDS: Array<{ type: TypeFilter; label: string; hint: string; tone: "indigo" | "emerald" | "amber" | "rose"; icon: React.ReactNode }> = [
  { type: "", label: "Total Colleges", hint: "Active colleges", tone: "indigo", icon: <Landmark className="h-4 w-4" /> },
  { type: "SELF", label: "Self", hint: "Direct admission", tone: "emerald", icon: <Building2 className="h-4 w-4" /> },
  { type: "OTHER", label: "Other", hint: "Through a mediator", tone: "amber", icon: <Handshake className="h-4 w-4" /> },
  { type: "NOT_SET", label: "Type Not Set", hint: "Edit to choose Self or Other", tone: "rose", icon: <HelpCircle className="h-4 w-4" /> },
];

export function CollegesScreen() {
  const toast = useToast();
  const [colleges, setColleges] = useState<CollegeRecord[]>([]);
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [country, setCountry] = useState("");
  const [status, setStatus] = useState("ACTIVE");
  const [type, setType] = useState<TypeFilter>("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const [collegeList, countryList] = await Promise.all([orgApi.colleges({ includeInactive: true }), studentsApi.countries()]);
      if (!run.isCurrent()) return;
      setColleges(unwrapList<CollegeRecord>(collegeList).items);
      setCountries(unwrapList<CountryOption>(countryList).items);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the colleges", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [toast]);
  const reload = useLiveData(load);
  const close = useCallback(() => setPopup(null), []);

  const openEmployees = async (college: CollegeRecord) => {
    try {
      setEmployees(unwrapList<EmployeeRecord>(await orgApi.employees({ page: 1, limit: 50 })).items);
      setPopup({ kind: "employees", college });
    } catch (error) {
      toast.error("Could not load the employees", errorText(error));
    }
  };
  const deactivate = async (college: CollegeRecord) => {
    setBusy(true);
    try {
      await orgApi.deactivateCollege(college.id);
      toast.success("College deactivated");
      close();
    } catch (error) {
      toast.error("College was not deactivated", errorText(error));
    } finally {
      setBusy(false);
      void reload();
    }
  };

  const active = colleges.filter(({ isActive }) => isActive !== false);
  const wanted = search.trim().toLowerCase();
  const found = colleges.filter((college) =>
    (!status || (college.isActive === false ? "INACTIVE" : "ACTIVE") === status)
    && (!country || college.country === country)
    && matchesType(college, type)
    && (!wanted || [college.name, college.code, college.city, college.state, college.country].some((value) => value?.toLowerCase().includes(wanted))));
  // Fewer results can make the current page disappear.
  const shownPage = Math.min(page, Math.max(1, Math.ceil(found.length / pageSize)));
  const filter = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setPage(1);
  };

  const columns: Column<CollegeRecord>[] = [
    { key: "#", header: "#", render: (_college, index) => (shownPage - 1) * pageSize + index + 1 },
    { key: "name", header: "College Name", render: (r) => <div><p className="font-medium">{r.name}</p>{r.code && <p className="text-xs text-ink-muted">{r.code}</p>}</div> },
    { key: "country", header: "Country", render: (r) => r.country || "—" },
    { key: "state", header: "State", render: (r) => r.state || "—" },
    { key: "city", header: "City", render: (r) => r.city || "—" },
    { key: "type", header: "Self/Other", render: (r) => <CollegeTypeBadge type={r.collegeType} /> },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.isActive === false ? "INACTIVE" : "ACTIVE"} /> },
    {
      key: "actions",
      header: "Action",
      render: (college) => (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setPopup({ kind: "edit", college })}>Edit</Button>
          <Button size="sm" variant="soft" icon={<Users className="h-3.5 w-3.5" />} onClick={() => void openEmployees(college)}>Employees</Button>
          {college.isActive !== false && <Button size="sm" variant="danger" onClick={() => setPopup({ kind: "deactivate", college })}>Deactivate</Button>}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Colleges"
        subtitle="Colleges we admit students to, directly or through a mediator."
        actions={<Button icon={<Plus className="h-4 w-4" />} disabled={loading} onClick={() => setPopup({ kind: "create" })}>Add College</Button>}
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {CARDS.map((card) => (
          <button
            key={card.label}
            type="button"
            aria-pressed={type === card.type}
            onClick={() => filter(setType)(card.type)}
            className={cn("rounded-card text-left transition focus:outline-none focus:ring-2 focus:ring-brand/25", type === card.type && "ring-2 ring-brand/40")}
          >
            <KpiCard label={card.label} hint={card.hint} tone={card.tone} icon={card.icon} value={loading ? "—" : active.filter((college) => matchesType(college, card.type)).length} />
          </button>
        ))}
      </div>

      <div className="mb-4 grid items-end gap-3 rounded-card border border-borderline bg-white p-3 shadow-card sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            value={search}
            onChange={(event) => filter(setSearch)(event.target.value)}
            placeholder="Search name, code, city or state…"
            aria-label="Search colleges"
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/15"
          />
        </div>
        <Select
          label="Country"
          aria-label="Country"
          placeholder="All"
          value={country}
          options={[...new Set(colleges.flatMap((college) => college.country || []))].sort().map((name) => ({ value: name, label: name }))}
          onChange={(event) => filter(setCountry)(event.target.value)}
        />
        <Select label="Status" aria-label="Status" placeholder="All" value={status} options={[{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }]} onChange={(event) => filter(setStatus)(event.target.value)} />
      </div>

      <DataTable
        columns={columns}
        rows={found.slice((shownPage - 1) * pageSize, shownPage * pageSize)}
        rowKey={({ id }) => id}
        loading={loading}
        emptyTitle="No colleges found"
        emptyDescription="Change the filters, or add a college."
      />
      <Pagination page={shownPage} pageSize={pageSize} total={found.length} onPage={setPage} onPageSize={filter(setPageSize)} />

      {(popup?.kind === "create" || popup?.kind === "edit") && (
        <CollegeFormModal
          college={popup.kind === "edit" ? popup.college : null}
          countries={countries}
          onClose={close}
          onSaved={() => {
            close();
            void reload();
          }}
        />
      )}
      {popup?.kind === "employees" && <CollegeEmployeesModal open college={popup.college} employees={employees} onClose={close} onSaved={() => void reload()} />}
      {popup?.kind === "deactivate" && (
        <ConfirmModal title="Deactivate college?" confirmLabel="Deactivate" busy={busy} onClose={close} onConfirm={() => void deactivate(popup.college)}>
          <span className="font-medium text-ink">{popup.college.name}</span> can no longer be chosen for new students. Existing records stay. It cannot be activated again from the CRM.
        </ConfirmModal>
      )}
    </>
  );
}

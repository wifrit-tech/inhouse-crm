"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { FolderOpen } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { OptionBadge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { ApplicationDrawer } from "@/features/admissions/ApplicationDrawer";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { numberColumn } from "@/features/batches/columns";
import { useBatchList } from "@/features/batches/hooks";
import { momentDay } from "@/features/batches/types";
import { personColumns, text } from "@/features/consultancy/columns";
import { useDocumentData } from "@/features/documents/useDocumentData";
import { filterChoices } from "@/features/dropdowns/options";
import type { BatchQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isOrgAdmin } from "@/lib/nav-access";
import { admissionCellApi, type AdmissionCellApplication, type AdmissionCellReference, type Choice } from "./types";

const PAGES: Record<Choice, { title: string; subtitle: string }> = {
  1: { title: "1st College Apply", subtitle: "The first college application of every student whose registration fee is complete." },
  2: { title: "2nd College Apply (Optional)", subtitle: "Only students who also applied to a second college." },
};
const college = (name: string | null) => <span className="line-clamp-2 min-w-32">{text(name)}</span>;

const COLUMNS: BatchColumn<AdmissionCellApplication>[] = [
  { key: "appliedAt", header: "Application Date", sortKey: "appliedAt", className: "whitespace-nowrap", render: (r) => momentDay(r.appliedAt) },
  personColumns.registrationId,
  personColumns.fullName,
  personColumns.fatherName,
  personColumns.phone,
  personColumns.branch,
  personColumns.counsellor,
  { key: "college", header: "College", sortKey: "applicationCollege", render: (r) => college(r.college) },
  { key: "collegeCountry", header: "Country", sortKey: "collegeCountry", render: (r) => r.collegeCountry },
  { key: "status", header: "Application Status", sortKey: "status", render: (r) => <OptionBadge status={{ code: r.status, label: r.statusLabel }} /> },
  { key: "examStatus", header: "Exam Status", sortKey: "examStatus", render: (r) => <OptionBadge status={{ code: r.examStatus, label: r.examStatusLabel }} /> },
  { key: "officer", header: "Officer", sortKey: "officer", render: (r) => r.officer ?? <span className="text-ink-muted">Unassigned</span> },
];
const FIRST_CHOICE_COLUMNS: BatchColumn<AdmissionCellApplication>[] = [
  { key: "firstCollege", header: "1st College", sortKey: "choiceOne", render: (r) => college(r.firstCollege) },
  { key: "firstStatus", header: "1st College Status", sortKey: "firstStatus", render: (r) => (r.firstStatus ? <OptionBadge status={{ code: r.firstStatus, label: r.firstStatusLabel }} /> : "—") },
];
const OPEN = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-indigo-100 bg-brand-soft px-3 text-xs font-medium text-brand hover:bg-indigo-100";
const named = (items: Array<{ id: string; name: string }> = []) => items.map(({ id, name }) => ({ value: id, label: name }));

/** Both lists of the Admission Cell. Only people who may open an application get the Open button. */
export function AdmissionCellList({ choice }: { choice: Choice }) {
  const { session } = useAuth();
  const isAdmin = isOrgAdmin(session), isOfficer = session?.user.role.toUpperCase() === "ADMISSION";
  const { data: reference } = useDocumentData<AdmissionCellReference>(admissionCellApi.referenceData);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  const fetchPage = useCallback(async (query: BatchQuery) => {
    try {
      const reply = await admissionCellApi.applications(choice, { ...query, status: status || undefined });
      setFailed(false);
      return reply;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [choice, status]);
  const list = useBatchList<AdmissionCellApplication>(fetchPage);
  const { filters, setFilters } = list;

  const colleges = reference?.colleges ?? [];
  const collegesIn = (countries: string[]) => colleges.filter(({ country }) => !countries.length || countries.includes(country));

  const columns: BatchColumn<AdmissionCellApplication>[] = [
    numberColumn(list.page, list.pageSize),
    ...COLUMNS,
    ...(choice === 2 ? FIRST_CHOICE_COLUMNS : []),
    ...(isAdmin || isOfficer
      ? [{
          key: "actions",
          header: "Actions",
          fixed: true,
          render: (r: AdmissionCellApplication) =>
            isAdmin ? (
              <button type="button" className={OPEN} aria-label={`Open application: ${r.fullName}`} onClick={() => setOpenId(r.applicationId)}>
                <FolderOpen className="h-3.5 w-3.5" /> Open
              </button>
            ) : r.slug ? (
              <Link className={OPEN} aria-label={`Open application: ${r.fullName}`} href={`/admission-portal/applications/${encodeURIComponent(r.slug)}`}>
                <FolderOpen className="h-3.5 w-3.5" /> Open
              </Link>
            ) : "—",
        }]
      : []),
  ];

  return (
    <>
      <PageHeader {...PAGES[choice]} />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          label="Search"
          type="search"
          maxLength={100}
          placeholder="Name, father name, student ID or mobile"
          value={filters.search}
          onChange={(event) => setFilters({ ...filters, search: event.target.value })}
        />
        <MultiSelect
          label="Country"
          placeholder="All countries"
          options={[...new Set(colleges.map(({ country }) => country))].sort().map((country) => ({ value: country, label: country }))}
          values={filters.countries}
          onChange={(countries) => {
            // A narrower country must not leave a hidden college behind.
            const shown = new Set(collegesIn(countries).map(({ id }) => id));
            setFilters({ ...filters, countries, collegeIds: filters.collegeIds.filter((id) => shown.has(id)) });
          }}
        />
        <MultiSelect
          label="College"
          placeholder="All colleges"
          options={collegesIn(filters.countries).map(({ id, name, country }) => ({ value: id, label: name, hint: country }))}
          values={filters.collegeIds}
          onChange={(collegeIds) => setFilters({ ...filters, collegeIds })}
        />
        <MultiSelect label="Branch" placeholder="All branches" options={named(reference?.branches)} values={filters.branchIds} onChange={(branchIds) => setFilters({ ...filters, branchIds })} />
        <MultiSelect label="Counsellor" placeholder="All counsellors" options={named(reference?.counsellors)} values={filters.counsellorIds} onChange={(counsellorIds) => setFilters({ ...filters, counsellorIds })} />
        <Select
          label="Application Status"
          placeholder="All statuses"
          options={filterChoices(reference?.statuses)}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            list.setPage(1);
          }}
        />
      </Card>
      <BatchTableToolbar columns={columns} hidden={hidden} onHidden={setHidden} conditions={list.conditions} total={list.total} canExport={false} />
      <DataTable
        columns={columns.filter(({ key }) => !hidden.includes(key)).map((column) => ({ ...column, className: cn("px-2.5", column.className) }))}
        rows={list.rows}
        rowKey={({ applicationId }) => applicationId}
        loading={list.loading}
        sort={list.sort}
        onSort={list.toggleSort}
        emptyTitle={failed ? "The list could not be loaded" : "No applications found"}
        emptyDescription={failed ? "Check your connection. The list tries again on its own every few seconds." : "Change the filters and try again."}
      />
      <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPage={list.setPage} onPageSize={list.setPageSize} />
      {isAdmin && <ApplicationDrawer applicationId={openId} onClose={() => setOpenId(null)} onChanged={list.reload} />}
    </>
  );
}

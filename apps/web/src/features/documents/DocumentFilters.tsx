"use client";

import React from "react";
import { DOCUMENT_STATUS_LABELS, DOCUMENT_STATUSES, OVERALL_STATUS_LABELS, OVERALL_STATUSES } from "@crm/shared/document-steps";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DateInput } from "@/components/ui/DateInput";
import { Input, Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import type { BatchQuery } from "@/lib/api";
import type { DocumentReference } from "./types";

/** The filters besides branch and search. */
export const NO_FILTERS = {
  courses: [] as string[],
  batchIds: [] as string[],
  typeIds: [] as string[],
  from: "",
  to: "",
  overall: "",
  documentStatus: "",
  /** Decision of one level. */
  status: "",
};
export type ExtraFilters = typeof NO_FILTERS;

export const extraQuery = ({ courses, batchIds, typeIds, ...values }: ExtraFilters): BatchQuery => ({
  ...Object.fromEntries(Object.entries(values).filter(([, value]) => value)),
  // A course name can contain a comma, so the names are sent as a JSON list.
  ...(courses.length ? { courses: JSON.stringify(courses) } : {}),
  ...(batchIds.length ? { batchIds: batchIds.join(",") } : {}),
  ...(typeIds.length ? { typeIds: typeIds.join(",") } : {}),
});

const named = (items: Array<{ id: string; name: string }>) => items.map(({ id, name }) => ({ value: id, label: name }));
const STATUS_OPTIONS = [
  { value: "PENDING", label: "Pending (V1 or V2)" },
  { value: "REJECTED", label: "Rejected (V1 or V2)" },
  ...DOCUMENT_STATUSES.map((value) => ({ value, label: DOCUMENT_STATUS_LABELS[value] })),
];
const OVERALL_OPTIONS = OVERALL_STATUSES.map((value) => ({ value, label: OVERALL_STATUS_LABELS[value] }));

export interface FilterCardProps {
  reference: DocumentReference;
  branchIds: string[];
  search: string;
  extra: ExtraFilters;
  onChange: (change: { branchIds?: string[]; search?: string; extra?: Partial<ExtraFilters> }) => void;
  onClear: () => void;
  /** Lists of documents filter by the upload day, and lists of students by the registration day. */
  dates: "Uploaded" | "Registered";
  /** Status filters of the student lists. The lists of a level have buttons instead. */
  statuses?: boolean;
}

export function FilterCard({ reference, branchIds, search, extra, onChange, onClear, dates, statuses }: FilterCardProps) {
  const set = (values: Partial<ExtraFilters>) => onChange({ extra: values });
  const active = Boolean(search || branchIds.length || Object.keys(extraQuery({ ...extra, status: "" })).length);
  return (
    <Card className="mb-4 p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input label="Search Student" type="search" maxLength={100} placeholder="Name, father name, student ID or mobile" value={search} onChange={(event) => onChange({ search: event.target.value })} />
        <MultiSelect label="Course" placeholder="All courses" options={reference.courses.map((name) => ({ value: name, label: name }))} values={extra.courses} onChange={(courses) => set({ courses })} />
        <MultiSelect label="Batch" placeholder="All batches" options={named(reference.batches)} values={extra.batchIds} onChange={(batchIds) => set({ batchIds })} />
        <MultiSelect label="Branch" placeholder="All branches" options={named(reference.branches)} values={branchIds} onChange={(ids) => onChange({ branchIds: ids })} />
        <MultiSelect label="Document Type" placeholder="All documents" options={reference.types.map(({ id, label }) => ({ value: id, label }))} values={extra.typeIds} onChange={(typeIds) => set({ typeIds })} />
        {statuses && (
          <>
            <Select label="Document Status" placeholder="All statuses" options={STATUS_OPTIONS} value={extra.documentStatus} onChange={(event) => set({ documentStatus: event.target.value })} />
            <Select label="Overall Status" placeholder="All students" options={OVERALL_OPTIONS} value={extra.overall} onChange={(event) => set({ overall: event.target.value })} />
          </>
        )}
        <DateInput label={`${dates} From`} value={extra.from} onChange={(from) => set({ from })} />
        <DateInput label={`${dates} To`} value={extra.to} onChange={(to) => set({ to })} />
      </div>
      {active && <Button size="sm" variant="ghost" className="mt-3" onClick={onClear}>Clear filters</Button>}
    </Card>
  );
}

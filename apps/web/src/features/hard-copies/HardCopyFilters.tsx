"use client";

import React from "react";
import { HARD_COPY_DOCUMENTS, HARD_COPY_LABELS, HARD_COPY_STATUS_LABELS, HARD_COPY_STATUSES, MANDATORY_HARD_COPIES, type HardCopyStatus } from "@crm/shared/hard-copies";
import { DateInput } from "@/components/ui/DateInput";
import { Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import type { FilterValues } from "@/features/batches/types";
import { FilterPanel } from "./FilterPanel";
import { paperQuery, type HardCopyReference, type PaperFilters } from "./types";

export const named = (items: Array<{ id: string; name: string }> = []) => items.map(({ id, name }) => ({ value: id, label: name }));
const DOCUMENTS = HARD_COPY_DOCUMENTS.map((value) => ({ value, label: `${HARD_COPY_LABELS[value]} (${MANDATORY_HARD_COPIES.includes(value) ? "mandatory" : "optional"})` }));
const STATUSES = HARD_COPY_STATUSES.map((value) => ({ value, label: HARD_COPY_STATUS_LABELS[value] }));

export function HardCopyFilters({ reference, filters, onFilters, paper, onPaper, status, onStatus, onClear }: {
  reference: HardCopyReference | null;
  filters: FilterValues;
  onFilters: (values: FilterValues) => void;
  paper: PaperFilters;
  onPaper: (values: PaperFilters) => void;
  status: HardCopyStatus | "";
  /** Only the report has this choice. The other pages are a status themselves. */
  onStatus?: (status: HardCopyStatus | "") => void;
  onClear: () => void;
}) {
  const used = [filters.branchIds.length, filters.collegeIds.length, ...Object.values(paperQuery(paper)), onStatus && status].filter(Boolean).length;
  return (
    <FilterPanel search={filters.search} onSearch={(search) => onFilters({ ...filters, search })} used={used} onClear={onClear}>
      {onStatus && <Select label="Status" placeholder="All active students" options={STATUSES} value={status} onChange={(event) => onStatus(event.target.value as HardCopyStatus | "")} />}
      <MultiSelect label="College" placeholder="All colleges" options={named(reference?.colleges)} values={filters.collegeIds} onChange={(collegeIds) => onFilters({ ...filters, collegeIds })} />
      <MultiSelect label="Rack" placeholder="All racks" options={named(reference?.racks)} values={paper.rackIds} onChange={(rackIds) => onPaper({ ...paper, rackIds })} />
      <MultiSelect label="Branch" placeholder="All branches" options={named(reference?.branches)} values={filters.branchIds} onChange={(branchIds) => onFilters({ ...filters, branchIds })} />
      <MultiSelect label={status === "NOT_RECEIVED" ? "Missing Document" : "Received Document"} placeholder="Any document" options={DOCUMENTS} values={paper.documents} onChange={(documents) => onPaper({ ...paper, documents })} />
      <DateInput label="Received From" value={paper.from} onChange={(from) => onPaper({ ...paper, from })} />
      <DateInput label="Received To" value={paper.to} onChange={(to) => onPaper({ ...paper, to })} />
    </FilterPanel>
  );
}

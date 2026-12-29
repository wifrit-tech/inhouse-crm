"use client";

import React, { useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Field, Select } from "@/components/ui/Input";
import { MultiSelect, type SelectOption } from "@/components/ui/MultiSelect";
import { batchLabel, calendarDay, EMPTY_FILTERS, type BatchReference, type FilterValues, type StudentListName } from "./types";

type ListFilter = "batchIds" | "collegeIds" | "countries" | "branchIds" | "counsellorIds" | "managerIds" | "sourceTypes";
type StatusFilter = "flyStatus" | "assignment" | "invitation" | "visa" | "ticket";
type DateFilter = "batchDate" | "flyDate" | "assigned";
type FilterName = ListFilter | StatusFilter | DateFilter;

const LIST_LABELS: Record<ListFilter, string> = {
  batchIds: "Batch", collegeIds: "University/College", countries: "Country", branchIds: "Branch",
  counsellorIds: "Counsellor", managerIds: "Who Manage", sourceTypes: "Source Type",
};
const STATUSES: Record<StatusFilter, { label: string; options: SelectOption[] }> = {
  flyStatus: { label: "Fly Status", options: [{ value: "FLY", label: "Fly" }, { value: "NOT_FLY", label: "Not Fly" }] },
  assignment: { label: "Assignment Status", options: [{ value: "ASSIGNED", label: "Assigned" }, { value: "UNASSIGNED", label: "Not Assigned" }] },
  invitation: { label: "Invitation Status", options: [{ value: "PENDING", label: "Pending" }, { value: "RECEIVED", label: "Received" }] },
  visa: { label: "Visa Status", options: [{ value: "PENDING", label: "Pending" }, { value: "RECEIVED", label: "Received" }] },
  ticket: { label: "Ticket Status", options: [{ value: "PENDING", label: "Pending" }, { value: "COMPLETED", label: "Completed" }] },
};
const DATES: Record<DateFilter, { label: string; from: keyof FilterValues; to: keyof FilterValues }> = {
  batchDate: { label: "Batch Date", from: "batchDateFrom", to: "batchDateTo" },
  flyDate: { label: "Fly Date", from: "flyDateFrom", to: "flyDateTo" },
  assigned: { label: "Assigned Date", from: "assignedFrom", to: "assignedTo" },
};
const SOURCE_TYPES: SelectOption[] = [{ value: "CRM", label: "CRM" }, { value: "AGENT", label: "Agent" }];

const isStatus = (name: FilterName): name is StatusFilter => name in STATUSES;
const isDate = (name: FilterName): name is DateFilter => name in DATES;

/** Each page shows only the filters that make sense there. */
const LAYOUT: Record<"batches" | "eligible" | StudentListName, { search: string; main: FilterName[]; more: FilterName[] }> = {
  batches: { search: "Search Batch No, name or college…", main: ["collegeIds", "flyStatus", "batchDate"], more: ["countries", "batchIds", "managerIds"] },
  eligible: { search: "Search Lead ID, Student ID, name or mobile…", main: ["branchIds", "counsellorIds", "sourceTypes"], more: [] },
  apply: {
    search: "Search Lead ID, Student ID, name or mobile…",
    main: ["assignment", "collegeIds", "batchIds"],
    more: ["countries", "branchIds", "counsellorIds", "sourceTypes", "managerIds", "flyStatus", "batchDate", "assigned"],
  },
  assigned: {
    search: "Search Lead ID, Student ID, name or mobile…",
    main: ["batchIds", "invitation", "visa", "ticket"],
    more: ["collegeIds", "countries", "branchIds", "counsellorIds", "sourceTypes", "managerIds", "flyStatus", "batchDate", "flyDate", "assigned"],
  },
  final: {
    search: "Search Lead ID, Student ID, name or mobile…",
    main: ["batchIds", "collegeIds", "flyDate"],
    more: ["countries", "branchIds", "counsellorIds", "sourceTypes", "managerIds", "flyStatus", "batchDate", "assigned"],
  },
};

/** Colleges follow the chosen countries, and batches follow the chosen colleges. */
const availableOptions = (reference: BatchReference, values: FilterValues) => {
  const colleges = reference.colleges.filter(({ country }) => !values.countries.length || values.countries.includes(country));
  const collegeIds = new Set(values.collegeIds.length ? values.collegeIds : colleges.map(({ id }) => id));
  const narrowed = values.countries.length > 0 || values.collegeIds.length > 0;
  return { colleges, batches: reference.batches.filter(({ collegeId }) => !narrowed || (collegeId !== null && collegeIds.has(collegeId))) };
};

export function BatchFilters({ list, values, onChange, reference, singleBatch = false }: {
  list: keyof typeof LAYOUT;
  values: FilterValues;
  onChange: (values: FilterValues) => void;
  reference: BatchReference;
  /** The list already shows one batch, so filters about batches make no sense. */
  singleBatch?: boolean;
}) {
  const useful = (name: FilterName) => !singleBatch || !["batchIds", "collegeIds", "countries", "managerIds", "flyStatus", "batchDate"].includes(name);
  const search = LAYOUT[list].search, main = LAYOUT[list].main.filter(useful), more = LAYOUT[list].more.filter(useful);
  const [showMore, setShowMore] = useState(false);

  const change = (patch: Partial<FilterValues>) => {
    const next = { ...values, ...patch };
    // A narrower country or college must not leave hidden choices behind.
    if (patch.countries || patch.collegeIds) {
      const collegeIds = new Set(availableOptions(reference, { ...next, collegeIds: [] }).colleges.map(({ id }) => id));
      next.collegeIds = next.collegeIds.filter((id) => collegeIds.has(id));
      const batchIds = new Set(availableOptions(reference, next).batches.map(({ id }) => id));
      next.batchIds = next.batchIds.filter((id) => batchIds.has(id));
    }
    onChange(next);
  };

  const available = availableOptions(reference, values);
  const named = (items: Array<{ id: string; name: string }>) => items.map(({ id, name }) => ({ value: id, label: name }));
  const batchOptions = (batches: BatchReference["batches"]) =>
    batches.map((batch) => ({ value: batch.id, label: batchLabel(batch), hint: calendarDay(batch.departureDate) }));
  const countryOptions = [...new Set(reference.colleges.map(({ country }) => country))].sort().map((country) => ({ value: country, label: country }));
  const options: Record<ListFilter, SelectOption[]> = {
    batchIds: batchOptions(available.batches),
    collegeIds: available.colleges.map(({ id, name, country }) => ({ value: id, label: name, hint: country })),
    countries: countryOptions,
    branchIds: named(reference.branches),
    counsellorIds: named(reference.counsellors),
    managerIds: named(reference.managers),
    sourceTypes: SOURCE_TYPES,
  };

  const control = (name: FilterName) => {
    if (isStatus(name))
      return (
        <Select key={name} label={STATUSES[name].label} aria-label={STATUSES[name].label} placeholder="All" value={values[name]} options={STATUSES[name].options} onChange={(event) => change({ [name]: event.target.value })} />
      );
    if (isDate(name)) {
      const { label, from, to } = DATES[name];
      return (
        <Field key={name} label={label} className="sm:col-span-2 lg:col-span-1">
          <div className="flex items-start gap-1.5">
            <DateInput aria-label={`${label} from`} value={String(values[from])} onChange={(iso) => change({ [from]: iso })} />
            <span className="pt-2 text-xs text-ink-muted">to</span>
            <DateInput aria-label={`${label} to`} value={String(values[to])} onChange={(iso) => change({ [to]: iso })} />
          </div>
        </Field>
      );
    }
    return <MultiSelect key={name} label={LIST_LABELS[name]} options={options[name]} values={values[name]} onChange={(chosen) => change({ [name]: chosen })} />;
  };

  const chips: Array<{ key: string; text: string; clear: Partial<FilterValues> }> = [];
  if (values.search.trim()) chips.push({ key: "search", text: `Search: ${values.search.trim()}`, clear: { search: "" } });
  if (values.withStudents)
    chips.push({ key: "withStudents", text: values.withStudents === "FINAL" ? "Batches with final students" : "Batches with assigned students", clear: { withStudents: "" } });
  for (const name of [...main, ...more]) {
    if (isStatus(name)) {
      const chosen = STATUSES[name].options.find(({ value }) => value === values[name]);
      if (chosen) chips.push({ key: name, text: `${STATUSES[name].label}: ${chosen.label}`, clear: { [name]: "" } });
    } else if (isDate(name)) {
      const { label, from, to } = DATES[name];
      const start = String(values[from]), end = String(values[to]);
      if (start || end)
        chips.push({ key: name, text: `${label}: ${start ? calendarDay(start) : "any"} to ${end ? calendarDay(end) : "any"}`, clear: { [from]: "", [to]: "" } });
    } else
      for (const value of values[name]) {
        const label = options[name].find((option) => option.value === value)?.label ?? "Unknown";
        chips.push({ key: `${name}:${value}`, text: `${LIST_LABELS[name]}: ${label}`, clear: { [name]: values[name].filter((item) => item !== value) } });
      }
  }

  return (
    <div className="mb-4 space-y-3 rounded-card border border-borderline bg-white p-3 shadow-card">
      <div className="grid items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            value={values.search}
            maxLength={100}
            onChange={(event) => change({ search: event.target.value })}
            placeholder={search}
            aria-label={search.replace("…", "")}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/15"
          />
        </div>
        {main.map(control)}
        {more.length > 0 && (
          <Button variant="secondary" icon={<SlidersHorizontal className="h-4 w-4" />} aria-expanded={showMore} onClick={() => setShowMore((shown) => !shown)}>
            {showMore ? "Fewer Filters" : "More Filters"}
          </Button>
        )}
      </div>
      {showMore && <div className="grid items-end gap-2.5 border-t border-borderline pt-3 sm:grid-cols-2 lg:grid-cols-4">{more.map(control)}</div>}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map(({ key, text, clear }) => (
            <button
              key={key}
              type="button"
              onClick={() => change(clear)}
              aria-label={`Remove filter ${text}`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-indigo-100 bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand hover:bg-indigo-100"
            >
              <span className="truncate">{text}</span>
              <X className="h-3 w-3 shrink-0" />
            </button>
          ))}
          <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className="px-2 py-1 text-xs font-medium text-ink-secondary hover:text-rose-600">Clear All</button>
        </div>
      )}
    </div>
  );
}

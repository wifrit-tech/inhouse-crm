"use client";

import React from "react";
import { Filter, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Field, Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { calendarDay } from "@/features/batches/types";
import { EMPTY_FILTERS, type ConsultancyReference, type StudentFilterValues } from "./types";

type ListFilter = "branchIds" | "counsellorIds" | "countries" | "collegeIds" | "sources";
const LISTS: Record<ListFilter, { label: string; all: string }> = {
  branchIds: { label: "Branch", all: "All Branches" },
  counsellorIds: { label: "Counsellor", all: "All Counsellors" },
  countries: { label: "Country", all: "All Countries" },
  collegeIds: { label: "University/College", all: "All Colleges" },
  sources: { label: "Student Source", all: "All" },
};

/** Each list has its own status, such as Fee Added or Dues. */
export interface StatusFilter { label: string; options: Record<string, { label: string }> }

const optionsFor = (reference: ConsultancyReference, values: StudentFilterValues) => {
  const named = (items: Array<{ id: string; name: string }>) => items.map(({ id, name }) => ({ value: id, label: name }));
  return {
    branchIds: named(reference.branches),
    counsellorIds: named(reference.counsellors),
    countries: [...new Set(reference.colleges.map(({ country }) => country))].sort().map((country) => ({ value: country, label: country })),
    // Colleges follow the chosen countries.
    collegeIds: reference.colleges
      .filter(({ country }) => !values.countries.length || values.countries.includes(country))
      .map(({ id, name, country }) => ({ value: id, label: name, hint: country })),
    sources: named(reference.sources),
  };
};

/** Nothing reloads until Apply Filter is pressed. */
export function StudentFilters({ values, onChange, onApply, reference, status }: {
  values: StudentFilterValues;
  onChange: (values: StudentFilterValues) => void;
  onApply: (values: StudentFilterValues) => void;
  reference: ConsultancyReference;
  status: StatusFilter;
}) {
  const options = optionsFor(reference, values);
  const change = (patch: Partial<StudentFilterValues>) => {
    const next = { ...values, ...patch };
    // A narrower country must not leave a hidden college behind.
    if (patch.countries) {
      const shown = new Set(optionsFor(reference, next).collegeIds.map(({ value }) => value));
      next.collegeIds = next.collegeIds.filter((id) => shown.has(id));
    }
    onChange(next);
  };
  const list = (name: ListFilter) => (
    <MultiSelect key={name} label={LISTS[name].label} placeholder={LISTS[name].all} options={options[name]} values={values[name]} onChange={(chosen) => change({ [name]: chosen })} />
  );
  const datesReversed = Boolean(values.registeredFrom && values.registeredTo && values.registeredFrom > values.registeredTo);

  return (
    <form
      className="mb-4 rounded-card border border-borderline bg-white p-3 shadow-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (!datesReversed) onApply(values);
      }}
    >
      <div className="grid items-start gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Registration Date" error={datesReversed ? "The first date must not be after the second." : undefined}>
          <div className="flex items-start gap-1.5">
            <DateInput aria-label="Registration date from" value={values.registeredFrom} onChange={(iso) => change({ registeredFrom: iso })} />
            <span className="pt-2 text-xs text-ink-muted">to</span>
            <DateInput aria-label="Registration date to" value={values.registeredTo} onChange={(iso) => change({ registeredTo: iso })} />
          </div>
        </Field>
        {(["branchIds", "counsellorIds", "countries", "collegeIds"] as const).map(list)}
        <Select
          label={status.label}
          placeholder="All Status"
          value={values.feeStatus}
          options={Object.entries(status.options).map(([value, { label }]) => ({ value, label }))}
          onChange={(event) => change({ feeStatus: event.target.value })}
        />
        {list("sources")}
        <Field label="Search">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
            <input
              type="text"
              value={values.search}
              maxLength={100}
              onChange={(event) => change({ search: event.target.value })}
              placeholder="Lead ID, Student ID, name, mobile"
              aria-label="Search Lead ID, Student ID, name or mobile"
              className="h-9 w-full rounded-lg border border-borderline bg-white pl-9 pr-3 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            />
          </div>
        </Field>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button type="button" variant="secondary" icon={<RotateCcw className="h-4 w-4" />} onClick={() => onApply(EMPTY_FILTERS)}>Reset</Button>
        <Button type="submit" disabled={datesReversed} icon={<Filter className="h-4 w-4" />}>Apply Filter</Button>
      </div>
    </form>
  );
}

/** Says which filters the table and the cards use now. */
export function AppliedFilters({ values, reference, status }: { values: StudentFilterValues; reference: ConsultancyReference; status: StatusFilter }) {
  const options = optionsFor(reference, values);
  const chosen = (name: ListFilter) =>
    values[name].map((value) => options[name].find((option) => option.value === value)?.label ?? "Unknown").join(", ") || LISTS[name].all;
  const { registeredFrom: from, registeredTo: to } = values;
  const parts: Array<[string, string]> = [
    ...(["branchIds", "counsellorIds", "countries", "collegeIds"] as const).map((name): [string, string] => [LISTS[name].label, chosen(name)]),
    [status.label, status.options[values.feeStatus]?.label ?? "All Status"],
    [LISTS.sources.label, chosen("sources")],
    ["Registration Date", from || to ? `${from ? calendarDay(from) : "any"} to ${to ? calendarDay(to) : "any"}` : "All Dates"],
    ...(values.search.trim() ? [["Search", values.search.trim()] as [string, string]] : []),
  ];
  return (
    <p className="mb-4 flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-indigo-100 bg-brand-soft px-3 py-2 text-xs text-ink-secondary">
      {parts.map(([label, value]) => (
        <span key={label}>{label}: <span className="font-medium text-brand">{value}</span></span>
      ))}
    </p>
  );
}

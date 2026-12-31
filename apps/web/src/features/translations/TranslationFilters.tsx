"use client";

import React from "react";
import { Search } from "lucide-react";
import { DateInput } from "@/components/ui/DateInput";
import { Field, Select } from "@/components/ui/Input";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { EMPTY_FILTERS, STATUS_LABELS, type TranslationFilterValues, type TranslationReference } from "./types";

const named = (items: Array<{ id: string; name: string }>) => items.map(({ id, name }) => ({ value: id, label: name }));

export function TranslationFilters({ values, onChange, reference }: {
  values: TranslationFilterValues;
  onChange: (values: TranslationFilterValues) => void;
  reference: TranslationReference;
}) {
  const collegesOf = (countries: string[]) => reference.colleges.filter(({ country }) => !countries.length || countries.includes(country));
  const change = (patch: Partial<TranslationFilterValues>) => {
    const next = { ...values, ...patch };
    // A narrower country must not leave hidden colleges behind.
    if (patch.countries) {
      const available = new Set(collegesOf(patch.countries).map(({ id }) => id));
      next.collegeIds = next.collegeIds.filter((id) => available.has(id));
    }
    onChange(next);
  };
  const countries = [...new Set(reference.colleges.map(({ country }) => country))].sort().map((country) => ({ value: country, label: country }));
  const active = JSON.stringify(values) !== JSON.stringify(EMPTY_FILTERS);

  return (
    <div className="mb-4 rounded-card border border-borderline bg-white p-4 shadow-card">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">Filter Options</h2>
        {active
          ? <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className="text-xs font-medium text-brand hover:underline">Clear All</button>
          : <span className="text-xs text-ink-muted">Select multiple options to narrow results</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <DateInput label="Start Date" hint="Date of the current status" value={values.dateFrom} onChange={(dateFrom) => change({ dateFrom })} />
        <DateInput label="End Date" value={values.dateTo} onChange={(dateTo) => change({ dateTo })} />
        <Field label="Search">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
            <input
              type="text"
              value={values.search}
              maxLength={100}
              onChange={(event) => change({ search: event.target.value })}
              placeholder="ID, Name, Mobile…"
              aria-label="Search ID, name or mobile"
              className="h-9 w-full rounded-lg border border-borderline bg-white pl-9 pr-3 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
            />
          </div>
        </Field>
        <Select label="Source Type" aria-label="Source Type" placeholder="All (CRM & Agent)" value={values.sourceTypes} options={[{ value: "CRM", label: "CRM" }, { value: "AGENT", label: "Agent" }]} onChange={(event) => change({ sourceTypes: event.target.value })} />
        <MultiSelect label="Counsellor" options={named(reference.counsellors)} values={values.counsellorIds} onChange={(counsellorIds) => change({ counsellorIds })} />
        <MultiSelect label="Branch" options={named(reference.branches)} values={values.branchIds} onChange={(branchIds) => change({ branchIds })} />
        <MultiSelect label="Country" options={countries} values={values.countries} onChange={(chosen) => change({ countries: chosen })} />
        <MultiSelect label="College" options={collegesOf(values.countries).map(({ id, name, country }) => ({ value: id, label: name, hint: country }))} values={values.collegeIds} onChange={(collegeIds) => change({ collegeIds })} />
        <Select
          label="College Type"
          aria-label="College Type"
          placeholder="All"
          value={values.collegeType}
          options={[{ value: "SELF", label: "Self (direct)" }, { value: "OTHER", label: "Other (mediator)" }, { value: "NOT_SET", label: "Not set" }]}
          onChange={(event) => change({ collegeType: event.target.value })}
        />
        <MultiSelect label="Application Status" options={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))} values={values.statuses} onChange={(statuses) => change({ statuses })} />
        <MultiSelect label="Send to Translator" options={named(reference.translators)} values={values.translatorIds} onChange={(translatorIds) => change({ translatorIds })} />
      </div>
    </div>
  );
}

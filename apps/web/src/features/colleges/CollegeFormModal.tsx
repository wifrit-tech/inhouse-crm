"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { orgApi } from "@/lib/api";
import type { CollegeRecord } from "@/lib/types";

export interface CountryOption { id: string; name: string; isActive: boolean }

export function CollegeFormModal({ college, countries, onClose, onSaved }: {
  /** Null creates a new college. */
  college: CollegeRecord | null;
  countries: CountryOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [values, setValues] = useState({
    name: college?.name ?? "",
    code: college?.code ?? "",
    // Older colleges hold only the name of their country.
    countryId: college?.countryId ?? countries.find(({ name }) => name.toLowerCase() === college?.country?.toLowerCase())?.id ?? "",
    state: college?.state ?? "",
    city: college?.city ?? "",
    collegeType: college?.collegeType ?? "",
  });
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues((current) => ({ ...current, [key]: event.target.value })),
  });
  const missing = (key: keyof typeof values, message: string) => (checked && !values[key].trim() ? message : undefined);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setChecked(true);
    const country = countries.find(({ id }) => id === values.countryId);
    if (!values.name.trim() || !country || !values.state.trim() || !values.city.trim() || !values.collegeType) return;
    // The server refuses an inactive country, so an unchanged one is not sent again.
    const place = country.id === college?.countryId ? {} : { country: country.name, countryId: country.id };
    const body = { name: values.name.trim(), code: values.code.trim() || null, state: values.state.trim(), city: values.city.trim(), collegeType: values.collegeType, ...place };
    setBusy(true);
    try {
      await (college ? orgApi.updateCollege(college.id, body) : orgApi.createCollege(body));
      toast.success(college ? "College updated" : "College added");
      onSaved();
    } catch (error) {
      toast.error("College was not saved", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={college ? "Edit College" : "Add College"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="college-form" loading={busy}>Save College</Button>
        </>
      }
    >
      <form id="college-form" noValidate onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Input label="College Name" required maxLength={200} error={missing("name", "Enter the college name.")} {...field("name")} /></div>
        <Select
          label="Country"
          required
          placeholder="Select country"
          hint="Missing a country? Add it on the Students page."
          error={missing("countryId", "Choose the country.")}
          options={countries.filter(({ id, isActive }) => isActive || id === college?.countryId).map(({ id, name }) => ({ value: id, label: name }))}
          {...field("countryId")}
        />
        <Input label="State" required maxLength={120} error={missing("state", "Enter the state or region.")} {...field("state")} />
        <Input label="City" required maxLength={120} error={missing("city", "Enter the city.")} {...field("city")} />
        <Input label="College Code (Optional)" maxLength={80} {...field("code")} />
        <div className="sm:col-span-2">
          <Select
            label="College Type"
            required
            placeholder="Select type"
            hint="Self: we admit students directly. Other: admission goes through a mediator."
            error={missing("collegeType", "Choose Self or Other.")}
            options={[{ value: "SELF", label: "Self (direct admission)" }, { value: "OTHER", label: "Other (through a mediator)" }]}
            {...field("collegeType")}
          />
        </div>
      </form>
    </Modal>
  );
}

"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi, type BatchInput } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { humanizeEnum } from "@/lib/cn";
import type { BatchRecord } from "@/lib/types";
import { errorText, type BatchReference } from "./types";

/** Create and edit use the same form. Only an Organization Admin can choose Who Manage. */
export function BatchFormModal({ batch, defaultCollegeId = "", reference, isAdmin, onClose, onSaved }: {
  batch: BatchRecord | null;
  defaultCollegeId?: string;
  reference: BatchReference;
  isAdmin: boolean;
  onClose: () => void;
  onSaved: (batch: BatchRecord) => void;
}) {
  const toast = useToast();
  const [batchNo, setBatchNo] = useState(batch?.batchNo ?? "");
  const [name, setName] = useState(batch?.name ?? "");
  const [collegeId, setCollegeId] = useState(batch?.collegeId ?? defaultCollegeId);
  const [departureDate, setDepartureDate] = useState(batch?.departureDate.slice(0, 10) ?? "");
  const [flyStatus, setFlyStatus] = useState<BatchInput["flyStatus"]>(batch?.flyStatus ?? "NOT_FLY");
  const [managedById, setManagedById] = useState(batch?.managedById ?? "");
  const [destination, setDestination] = useState(batch?.destination ?? "");
  const [capacity, setCapacity] = useState(batch?.capacity ? String(batch.capacity) : "");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);

  const missing = {
    batchNo: !batchNo.trim() && "Enter the Batch No.",
    name: !name.trim() && "Enter the batch name.",
    collegeId: !collegeId && "Choose a college.",
    departureDate: !departureDate && "Enter the batch date.",
  };
  const errorOf = (field: keyof typeof missing) => (submitted && missing[field]) || undefined;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.values(missing).some(Boolean)) return;
    const body: BatchInput = {
      batchNo: batchNo.trim(),
      name: name.trim(),
      collegeId,
      departureDate,
      flyStatus,
      destination: destination.trim() || null,
      capacity: capacity ? Number(capacity) : null,
      ...(isAdmin ? { managedById: managedById || null } : {}),
    };
    setBusy(true);
    try {
      const saved = unwrapData<BatchRecord>(await (batch ? batchesApi.update(batch.id, body) : batchesApi.create(body)));
      toast.success(batch ? "Batch updated" : "Batch created");
      onSaved(saved);
    } catch (error) {
      toast.error("Batch was not saved", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const colleges = reference.colleges
    .filter(({ id, isActive }) => isActive || id === batch?.collegeId)
    .map(({ id, name: label, country }) => ({ value: id, label, hint: country }));
  const employees = reference.employees.map(({ id, name: label, role }) => ({ value: id, label, hint: humanizeEnum(role.replace("CRM_", "")) }));
  // Someone who has left is not in the list, but their name must still be visible.
  if (batch?.managedById && !employees.some(({ value }) => value === batch.managedById))
    employees.push({ value: batch.managedById, label: batch.managedBy ?? "Former employee", hint: "Not active" });

  return (
    <Modal
      open
      size="lg"
      title={batch ? "Update Batch" : "Create Batch"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="batch-form" loading={busy}>{batch ? "Update Batch" : "Create Batch"}</Button>
        </>
      }
    >
      <form id="batch-form" noValidate onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Input label="Batch No" required maxLength={40} value={batchNo} error={errorOf("batchNo")} onChange={(event) => setBatchNo(event.target.value)} />
        <Input label="Batch Name" required maxLength={120} value={name} error={errorOf("name")} onChange={(event) => setName(event.target.value)} />
        <MultiSelect single required label="University/College" placeholder="Select college…" options={colleges} values={collegeId ? [collegeId] : []} error={errorOf("collegeId")} onChange={([id]) => setCollegeId(id ?? "")} />
        <DateInput label="Batch Date" required value={departureDate} error={errorOf("departureDate")} onChange={setDepartureDate} />
        <Select
          label="Fly Status"
          value={flyStatus}
          onChange={(event) => setFlyStatus(event.target.value as BatchInput["flyStatus"])}
          options={[{ value: "NOT_FLY", label: "Not Fly" }, { value: "FLY", label: "Fly" }]}
        />
        {isAdmin ? (
          <MultiSelect single label="Who Manage" placeholder="Select employee…" hint="Shown as a name only. It gives no permission." options={employees} values={managedById ? [managedById] : []} onChange={([id]) => setManagedById(id ?? "")} />
        ) : (
          <Input label="Who Manage" disabled value={batch?.managedBy ?? "Not set"} hint="Only an Organization Admin can change this." />
        )}
        <Input label="Destination (optional)" maxLength={120} value={destination} onChange={(event) => setDestination(event.target.value)} />
        <Input label="Capacity (optional)" type="number" min={1} max={1000} step={1} value={capacity} hint="Leave empty for no limit." onChange={(event) => setCapacity(event.target.value)} />
      </form>
    </Modal>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { orgApi } from "@/lib/api";
import { isValidIndiaPhone } from "@/lib/cn";
import type { BranchRecord, BranchReferenceData } from "@/lib/types";

/** Swaps YYYY-MM-DD and DD-MM-YYYY. Returns "" when there is no date. */
export const flipDate = (value?: string | null) => (value ? value.slice(0, 10).split("-").reverse().join("-") : "");

const EMPTY = { branchName: "", address: "", contactNumber: "", stateId: "", city: "", openingDate: "", branchTypeId: "", pincode: "", managerId: "" };

/** Keeps the saved choice in the list even when it is no longer active. */
const withSaved = (options: Array<{ value: string; label: string }>, saved?: { value: string; label: string } | null) =>
  saved && !options.some(({ value }) => value === saved.value) ? [...options, saved] : options;

/** Adds a branch, or edits the one given. */
export function BranchFormModal({ open, branch, reference, onClose, onSaved }: {
  open: boolean;
  branch: BranchRecord | null;
  reference: BranchReferenceData;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(branch ? {
      branchName: branch.branchName,
      address: branch.address || "",
      contactNumber: branch.contactNumber || "",
      stateId: branch.stateId,
      city: branch.city || "",
      openingDate: flipDate(branch.openingDate),
      branchTypeId: branch.branchTypeId || "",
      pincode: branch.pincode || "",
      managerId: branch.managerId || "",
    } : EMPTY);
  }, [open, branch]);

  const field = (key: keyof typeof EMPTY) => ({
    value: form[key],
    onChange: (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value })),
  });

  const save = async () => {
    const phone = form.contactNumber.trim();
    const openingDate = form.openingDate.trim();
    if (!form.branchName.trim() || !form.stateId) { toast.error("Enter a title and choose a state"); return; }
    if (phone && !isValidIndiaPhone(phone)) { toast.error("Enter a valid 10-digit phone number"); return; }
    if (openingDate && !/^\d{2}-\d{2}-\d{4}$/.test(openingDate)) { toast.error("Enter the opening date as DD-MM-YYYY"); return; }
    const body = { ...form, contactNumber: phone, openingDate: flipDate(openingDate) };
    setBusy(true);
    try {
      await (branch ? orgApi.updateBranch(branch.id, body) : orgApi.createBranch(body));
      toast.success(branch ? "Branch updated" : "Branch created");
      onClose();
      onSaved();
    } catch (error) {
      toast.error("Could not save the branch", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const states = withSaved(reference.states.map(({ id, name }) => ({ value: id, label: name })), branch?.state && { value: branch.state.id, label: branch.state.name });
  const types = withSaved(reference.branchTypes.map(({ id, label }) => ({ value: id, label })), branch?.branchType && { value: branch.branchType.id, label: branch.branchType.label });
  const managers = withSaved(reference.employees.map(({ id, name }) => ({ value: id, label: name })), branch?.manager && { value: branch.manager.id, label: branch.manager.name });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={branch ? "Edit Branch" : "Add Branch"}
      size="md"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={save}>{branch ? "Save Branch" : "Create Branch"}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Title" required maxLength={160} {...field("branchName")} />
        <Input label="Address" maxLength={500} {...field("address")} />
        <Input label="Phone" type="tel" maxLength={24} {...field("contactNumber")} />
        <Select label="State" required placeholder="Select state" options={states} {...field("stateId")} />
        <Input label="City" maxLength={120} {...field("city")} />
        <Input label="Opening Date" placeholder="DD-MM-YYYY" inputMode="numeric" maxLength={10} {...field("openingDate")} />
        <Select label="Branch Type" placeholder="Select type" hint={types.length ? undefined : "Add types under Lookups, category branch_type."} options={types} {...field("branchTypeId")} />
        <Input label="Pincode" maxLength={20} {...field("pincode")} />
        <Select label="Manager" placeholder="No manager" options={managers} {...field("managerId")} />
      </div>
    </Modal>
  );
}

"use client";

import { useState } from "react";
import { PASSWORD_HINT, passwordPolicyError } from "@crm/shared/password";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/ToastProvider";
import { orgApi } from "@/lib/api";
import { isValidIndiaPhone } from "@/lib/cn";
import type { EmployeeOptions, ManagedEmployee } from "@/lib/types";
import { errorText, superiorChoices } from "./employee-labels";

interface DialogProps {
  employee: ManagedEmployee;
  onClose: () => void;
  onSaved: () => void;
}

/** Runs a save once at a time, then closes the popup and refreshes the list. */
function useSave({ onClose, onSaved }: DialogProps, failure: string) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const save = async (request: () => Promise<unknown>, success: string, details?: string) => {
    if (saving) return;
    setSaving(true);
    try {
      await request();
      toast.success(success, details);
      onSaved();
      onClose();
    } catch (error) {
      toast.error(failure, errorText(error));
      setSaving(false);
    }
  };
  return { saving, save };
}

const subtitle = ({ name, employeeNumber }: ManagedEmployee) => (employeeNumber ? `${name} (ID ${employeeNumber})` : name);

export function EditEmployeeModal({ options, ...props }: DialogProps & { options: EmployeeOptions }) {
  const { branches } = options;
  const { employee, onClose } = props;
  const { saving, save } = useSave(props, "Could not save the employee");
  const [name, setName] = useState(employee.name);
  const [phone, setPhone] = useState(employee.phone ?? "");
  const [designation, setDesignation] = useState(employee.designation ?? "");
  const [branchIds, setBranchIds] = useState(employee.branches.map(({ id }) => id));
  const [managerId, setManagerId] = useState(employee.manager ? [employee.manager.id] : []);
  const [submitted, setSubmitted] = useState(false);

  // A branch the employee already has stays in the list after it is deactivated. The same goes for their superior.
  const choices = [...branches, ...employee.branches.filter(({ id }) => !branches.some((branch) => branch.id === id))];
  const { manager } = employee;
  const superiors = superiorChoices(options).filter(({ value }) => value !== employee.id);
  if (manager && !superiors.some(({ value }) => value === manager.id)) superiors.push({ value: manager.id, label: manager.name, hint: undefined });
  const nameError = name.trim() ? "" : "Enter the employee's name.";
  const phoneError = !phone.trim() || isValidIndiaPhone(phone) ? "" : "Enter a valid 10-digit mobile number.";

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    setSubmitted(true);
    if (nameError || phoneError) return;
    void save(
      () => orgApi.updateEmployee(employee.id, { name: name.trim(), phone: phone.trim() || null, designation: designation.trim() || null, managerId: managerId[0] ?? null, branchIds }),
      "Employee updated",
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit Employee"
      subtitle={subtitle(employee)}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button loading={saving} onClick={() => submit()}>Save Changes</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Input label="Name" required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} error={submitted ? nameError : undefined} />
        <Input label="Mobile" type="tel" maxLength={24} value={phone} onChange={(e) => setPhone(e.target.value)} error={submitted ? phoneError : undefined} />
        <Input label="Designation" maxLength={120} value={designation} onChange={(e) => setDesignation(e.target.value)} />
        <Input label="Username" disabled value={employee.email} hint="The email address used to sign in." />
        <MultiSelect single label="Superior" placeholder="No superior" options={superiors} values={managerId} onChange={setManagerId} hint="For information only. It gives no access to leads." />
        <MultiSelect
          label="Branch"
          placeholder="No branch"
          options={choices.map((branch) => ({ value: branch.id, label: branch.name }))}
          values={branchIds}
          onChange={setBranchIds}
        />
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

export function ResetPasswordModal(props: DialogProps) {
  const { employee, onClose } = props;
  const { saving, save } = useSave(props, "Could not reset the password");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const passwordError = passwordPolicyError(password);
  const confirmError = password === confirm ? "" : "The two passwords are not the same.";

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    setSubmitted(true);
    if (passwordError || confirmError) return;
    void save(() => orgApi.resetEmployeePassword(employee.id, password), "Password changed", `${employee.name} must sign in with the new password.`);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Reset Password"
      subtitle={subtitle(employee)}
      size="sm"
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button loading={saving} onClick={() => submit()}>Reset Password</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <p className="text-xs text-ink-secondary">
          {employee.status === "INVITED"
            ? `${employee.name} has not accepted the invitation yet. Setting a password activates the account and cancels the invitation.`
            : `${employee.name} will be signed out everywhere.`}
        </p>
        <Input label="New Password" type="password" required autoComplete="new-password" hint={PASSWORD_HINT} value={password} onChange={(e) => setPassword(e.target.value)} error={submitted && passwordError ? passwordError : undefined} />
        <Input label="Confirm Password" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={submitted && confirmError ? confirmError : undefined} />
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

export function DeleteEmployeeModal(props: DialogProps) {
  const { employee, onClose } = props;
  const { saving, save } = useSave(props, "Could not delete the employee");
  return (
    <Modal
      open
      onClose={onClose}
      title="Delete Employee"
      subtitle={subtitle(employee)}
      size="sm"
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={saving} onClick={() => void save(() => orgApi.deleteEmployee(employee.id), "Employee deleted")}>Delete</Button>
        </>
      }
    >
      <div className="space-y-2 text-sm text-ink-secondary">
        <p>{employee.name} will be signed out and removed from this list. This cannot be undone here.</p>
        <p>Their history is kept, and their leads stay assigned to them until you move them. Their ID and email cannot be used for another employee.</p>
      </div>
    </Modal>
  );
}

"use client";

import { useCallback, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { PASSWORD_HINT, passwordPolicyError } from "@crm/shared/password";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { useToast } from "@/components/ui/ToastProvider";
import { orgApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { isValidIndiaPhone } from "@/lib/cn";
import type { EmployeeOptions } from "@/lib/types";
import { errorText, roleLabel, superiorChoices } from "./employee-labels";
import { PermissionChecklist } from "./PermissionChecklist";

const EMPTY = { name: "", email: "", phone: "", department: "", password: "", designation: "" };
const RANK: Record<string, number> = { NONE: 0, SELF: 1, TEAM: 2, ALL: 3 };

/** The account works at once, and the login details are emailed. */
export function AddEmployeeModal({ options, onClose, onSaved }: { options: EmployeeOptions; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [values, setValues] = useState(EMPTY);
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [managerId, setManagerId] = useState<string[]>([]);
  const [enabled, setEnabled] = useState<string[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Set when the account was added but its email could not be sent. */
  const [unsent, setUnsent] = useState<{ id: string } | null>(null);

  // Closing while saving would hide that the email could not be sent.
  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);

  const scopes = options.departments.find(({ value }) => value === values.department)?.scopes;
  // A permission outside the department is given for all records, so the signed-in user needs that access too.
  const choicesFor = (given: Record<string, string>) =>
    options.permissions.map(({ permission, scope }) => ({
      permission,
      scope: given[permission] ?? "ALL",
      disabled: RANK[scope]! < RANK[given[permission] ?? "ALL"]!,
    }));

  const chooseDepartment = (department: string) => {
    const given = options.departments.find(({ value }) => value === department)?.scopes ?? {};
    setValues((current) => ({ ...current, department }));
    setEnabled(choicesFor(given).filter(({ permission, disabled }) => given[permission] && !disabled).map(({ permission }) => permission));
  };

  const errors = {
    name: values.name.trim() ? "" : "Enter the employee's name.",
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()) ? "" : "Enter a valid email address.",
    phone: isValidIndiaPhone(values.phone) ? "" : "Enter a valid 10-digit mobile number.",
    department: values.department ? "" : "Choose a department.",
    branch: branchIds.length ? "" : "Choose at least one branch.",
    password: passwordPolicyError(values.password),
  };
  const shown = (name: keyof typeof errors) => (submitted && errors[name] ? errors[name] : undefined);
  const field = (name: keyof typeof EMPTY) => ({
    value: values[name],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setValues((current) => ({ ...current, [name]: event.target.value })),
  });

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setSubmitted(true);
    if (busy || Object.values(errors).some(Boolean)) return;
    setBusy(true);
    try {
      const { id, emailSent } = unwrapData<{ id: string; emailSent: boolean }>(await orgApi.createEmployee({
        name: values.name.trim(),
        email: values.email.trim(),
        phone: values.phone.trim(),
        department: values.department,
        branchIds,
        password: values.password,
        designation: values.designation.trim() || null,
        managerId: managerId[0] ?? null,
        permissions: enabled,
      }));
      onSaved();
      if (emailSent) {
        toast.success("Employee added", `The login details were sent to ${values.email.trim()}.`);
        onClose();
      } else setUnsent({ id });
    } catch (error) {
      toast.error("Could not add the employee", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!unsent || busy) return;
    setBusy(true);
    try {
      await orgApi.sendEmployeeLogin(unsent.id);
      toast.success("Login details sent", `Sent to ${values.email.trim()}.`);
      onClose();
    } catch (error) {
      toast.error("Could not send the login details", errorText(error));
      setBusy(false);
    }
  };

  if (unsent)
    return (
      <Modal
        open
        onClose={close}
        title="Employee added, email not sent"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
            {options.canViewPasswords && <Button loading={busy} onClick={() => void resend()}>Resend login details</Button>}
          </>
        }
      >
        <div className="space-y-2 text-sm text-ink-secondary">
          <p>The account of {values.name.trim()} is active, but the email to {values.email.trim()} could not be sent.</p>
          <p>
            {options.canViewPasswords
              ? "Try again now, or use Resend login details in the employee's row later."
              : "Passwords are not saved on this server, so the email cannot be sent again. Give the employee the password yourself."}
          </p>
        </div>
      </Modal>
    );

  return (
    <Modal
      open
      onClose={close}
      title="Add Employee"
      subtitle="The account is active at once, and the login details are emailed to the employee."
      size="lg"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={() => void submit()}>Add Employee</Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Input label="Name" required maxLength={160} error={shown("name")} {...field("name")} />
        <Input label="Email" type="email" required maxLength={254} autoComplete="off" hint="Used to sign in." error={shown("email")} {...field("email")} />
        <Input label="Phone Number" type="tel" required maxLength={24} error={shown("phone")} {...field("phone")} />
        <Select
          label="Department"
          required
          placeholder="Choose a department"
          value={values.department}
          onChange={(event) => chooseDepartment(event.target.value)}
          options={options.departments.map(({ value, name }) => ({ value, label: value.startsWith("role:") ? roleLabel(name) : name }))}
          error={shown("department")}
        />
        <MultiSelect
          label="Branch"
          required
          placeholder="Choose a branch"
          options={options.branches.map(({ id, name }) => ({ value: id, label: name }))}
          values={branchIds}
          onChange={setBranchIds}
          error={shown("branch")}
        />
        <div className="relative">
          <Input label="Password" type={showPassword ? "text" : "password"} required autoComplete="new-password" hint={PASSWORD_HINT} error={shown("password")} className="pr-10" {...field("password")} />
          <button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Hide the password" : "Show the password"} className="absolute right-2.5 top-[28px] rounded p-1 text-ink-muted hover:text-ink">
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <Input label="Designation" maxLength={120} {...field("designation")} />
        <MultiSelect single label="Superior" placeholder="No superior" options={superiorChoices(options)} values={managerId} onChange={setManagerId} hint="For information only. It gives no access to leads." />
        <section className="space-y-2 sm:col-span-2">
          <h3 className="text-xs font-medium text-ink">Permissions</h3>
          {scopes && <p className="text-xs text-ink-muted">The usual permissions of this department are ticked. Change them if needed.</p>}
          <PermissionChecklist choices={scopes ? choicesFor(scopes) : []} enabled={enabled} onChange={setEnabled} emptyText="Choose a department to see its permissions." />
        </section>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

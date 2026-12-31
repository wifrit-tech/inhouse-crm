"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { authApi } from "@/lib/api";
import { PASSWORD_HINT, passwordPolicyError } from "@crm/shared/password";

const EMPTY = { current: "", next: "", confirm: "" };

/** Lets an INTERNAL student or Organization Admin change their own password. It is optional and opens only from a button. */
export function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<typeof EMPTY>>({});
  const [busy, setBusy] = useState(false);

  const close = () => {
    setValues(EMPTY);
    setErrors({});
    onClose();
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const found: Partial<typeof EMPTY> = {};
    if (!values.current) found.current = "Enter your current password.";
    const policyError = passwordPolicyError(values.next);
    if (policyError) found.next = policyError;
    if (values.confirm !== values.next) found.confirm = "The two new passwords do not match.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      await authApi.changePassword({ currentPassword: values.current, newPassword: values.next });
      toast.success("Password changed", "Use the new password the next time you sign in.");
      close();
    } catch (err) {
      toast.error("Could not change the password", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const field = (name: keyof typeof EMPTY, label: string, autoComplete: string, hint?: string) => (
    <Input
      label={label}
      type="password"
      required
      autoComplete={autoComplete}
      hint={hint}
      error={errors[name]}
      value={values[name]}
      onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
    />
  );

  return (
    <Modal
      open={open}
      onClose={close}
      title="Change Password"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button type="submit" form="change-password-form" loading={busy}>Save Password</Button>
        </>
      }
    >
      <form id="change-password-form" noValidate className="space-y-3" onSubmit={save}>
        {field("current", "Current password", "current-password")}
        {field("next", "New password", "new-password", PASSWORD_HINT)}
        {field("confirm", "Confirm new password", "new-password")}
      </form>
    </Modal>
  );
}

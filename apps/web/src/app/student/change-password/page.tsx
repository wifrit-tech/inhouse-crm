"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { workspaceApi } from "../../../lib/crm-workspace";
import { Button, Input, safeUserMessage, useToast } from "../../../components/ui";

export default function StudentChangePasswordPage() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await workspaceApi.changeOwnStudentPassword(currentPassword, newPassword);
      toast({ title: "Password changed successfully.", tone: "success" });
      router.replace("/student/portal");
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not change the password.");
      setError(message);
      toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-md p-6 md:py-16">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold">Change temporary password</h1>
        <p className="mt-2 text-sm text-slate-600">Choose a new password before opening your student portal.</p>
        <form className="mt-5 space-y-4" onSubmit={(event) => void submit(event)}>
          <Input label="Temporary password" className="px-3 py-2" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          <Input label="New password" className="px-3 py-2" type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          <Input label="Confirm new password" className="px-3 py-2" type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <Button type="submit" loading={busy} className="w-full">Set new password</Button>
        </form>
      </section>
    </main>
  );
}

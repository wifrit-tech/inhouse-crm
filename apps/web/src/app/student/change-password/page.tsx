"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { WorkspaceError, workspaceApi } from "../../../lib/crm-workspace";

export default function StudentChangePasswordPage() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await workspaceApi.changeOwnStudentPassword(currentPassword, newPassword);
      router.replace("/student/portal");
    } catch (reason) {
      setError(reason instanceof WorkspaceError ? reason.message : reason instanceof Error ? reason.message : "Could not change the password.");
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
          <label className="block text-sm font-medium">Temporary password
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </label>
          <label className="block text-sm font-medium">New password
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          </label>
          <label className="block text-sm font-medium">Confirm new password
            <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <button disabled={busy} className="w-full rounded-lg bg-teal-700 px-4 py-2.5 font-medium text-white disabled:opacity-50">{busy ? "Saving…" : "Set new password"}</button>
        </form>
      </section>
    </main>
  );
}

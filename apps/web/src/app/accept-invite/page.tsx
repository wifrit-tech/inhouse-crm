"use client";
import { useState } from "react";
import { api, csrfFetch } from "../../lib/api";
import { Button, Input, safeUserMessage, useToast } from "../../components/ui";
export default function AcceptInvitePage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const token =
      new URLSearchParams(window.location.search).get("token") ?? "";
    setError("");
    if (password !== confirmPassword) {
      setError("Password and confirm password do not match.");
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const r = await csrfFetch(`${api}/api/auth/accept-invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, confirmPassword }),
        credentials: "include",
      });
      const body = (await r.json()) as { message?: string };
      if (!r.ok) {
        const message = safeUserMessage(body.message, "Unable to accept this invitation.");
        setError(message);
        toast({ title: message, tone: "error" });
        return;
      }
      const success = safeUserMessage(body.message, "Invitation accepted and you are now signed in.");
      setMessage(success);
      toast({ title: success, tone: "success" });
    } catch {
      setError("Unable to contact the server. Please try again.");
      toast({ title: "Unable to contact the server. Please try again.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="text-3xl font-semibold">Join your organization</h1>
      <p className="mt-2 text-slate-600">
        Set a strong password to accept your invitation.
      </p>
      <form className="mt-6 space-y-4" onSubmit={submit}>
        <Input
            label="New password"
            className="p-3"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        <Input
            label="Confirm password"
            className="p-3"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        <p className="text-xs text-slate-500">
          Use at least 12 characters with upper and lower case, a number, and a
          symbol.
        </p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {message ? (
          <p role="status">{message}</p>
        ) : (
          <Button type="submit" loading={busy}>Accept invitation</Button>
        )}
      </form>
    </main>
  );
}

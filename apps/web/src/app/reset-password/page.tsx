"use client";
import { useState } from "react";
import { api, csrfFetch } from "../../lib/api";
import { Button, Input, safeUserMessage, useToast } from "../../components/ui";
export default function ResetPasswordPage() {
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
      const r = await csrfFetch(`${api}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, confirmPassword }),
        credentials: "include",
      });
      const body = (await r.json().catch(() => ({}))) as { message?: string };
      if (!r.ok) {
        const message = safeUserMessage(body.message, "This reset link is invalid or expired.");
        setError(message);
        toast({ title: message, tone: "error" });
        return;
      }
      setMessage("Password changed. You can now sign in.");
      toast({ title: "Password changed. You can now sign in.", tone: "success" });
    } catch {
      setError("This reset link is invalid or expired.");
      toast({ title: "This reset link is invalid or expired.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="text-3xl font-semibold">Choose a new password</h1>
      <p className="mt-2 text-slate-600">
        Set a strong password to reset your password.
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
          <Button type="submit" loading={busy}>Save new password</Button>
        )}
      </form>
    </main>
  );
}

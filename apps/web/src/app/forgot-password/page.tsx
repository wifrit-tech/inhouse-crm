"use client";
import { useState } from "react";
import { api, csrfFetch } from "../../lib/api";
import { Button, Input, safeUserMessage, useToast } from "../../components/ui";
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="text-3xl font-semibold">Reset your password</h1>
      <p className="mt-2 text-slate-600">
        If the address belongs to an account, we’ll send a reset link.
      </p>
      <form
        className="mt-6 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            const r = await csrfFetch(`${api}/api/auth/forgot-password`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email }),
              credentials: "include",
            });
            const body = (await r.json().catch(() => ({}))) as { message?: string };
            if (!r.ok) {
              const message = safeUserMessage(body.message, "Unable to submit the request. Try again shortly.");
              setError(message);
              toast({ title: message, tone: "error" });
              return;
            }
            setDone(true);
            toast({ title: "If the address belongs to an account, a reset link is on its way.", tone: "success" });
          } catch {
            setError("Unable to submit the request. Try again shortly.");
            toast({ title: "Unable to submit the request. Try again shortly.", tone: "error" });
          } finally {
            setBusy(false);
          }
        }}
      >
        <Input
            label="Email"
            className="p-3"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        {done ? (
          <p role="status">
            If the address belongs to an account, a reset link is on its way.
          </p>
        ) : (
          <Button type="submit" loading={busy}>Send reset link</Button>
        )}
      </form>
    </main>
  );
}

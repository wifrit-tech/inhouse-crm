"use client";
import { useState } from "react";
import { api, csrfFetch } from "../../lib/api";
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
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
          setError("");
          try {
            const r = await csrfFetch(`${api}/api/auth/forgot-password`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email }),
              credentials: "include",
            });
            if (!r.ok) throw new Error();
            setDone(true);
          } catch {
            setError("Unable to submit the request. Try again shortly.");
          }
        }}
      >
        <label className="block text-sm">
          Email
          <input
            className="mt-1 w-full rounded-lg border p-3"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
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
          <button className="rounded-lg bg-indigo-700 px-4 py-3 text-white">
            Send reset link
          </button>
        )}
      </form>
    </main>
  );
}

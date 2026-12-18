"use client";
import { useState } from "react";
import { api, csrfFetch } from "../../lib/api";
export default function ResetPasswordPage() {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const token =
      new URLSearchParams(window.location.search).get("token") ?? "";
    setError("");
    if (password !== confirmPassword) {
      setError("Password and confirm password do not match.");
      return;
    }
    try {
      const r = await csrfFetch(`${api}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, confirmPassword }),
        credentials: "include",
      });
      if (!r.ok) throw new Error();
      setMessage("Password changed. You can now sign in.");
    } catch {
      setError("This reset link is invalid or expired.");
    }
  }
  return (
    <main className="mx-auto max-w-md px-6 py-20">
      <h1 className="text-3xl font-semibold">Choose a new password</h1>
      <p className="mt-2 text-slate-600">
        Set a strong password to reset your password.
      </p>
      <form className="mt-6 space-y-4" onSubmit={submit}>
        <label className="block text-sm">
          New password
          <input
            className="mt-1 w-full rounded-lg border p-3"
            type="password"
            minLength={12}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          Confirm password
          <input
            className="mt-1 w-full rounded-lg border p-3"
            type="password"
            minLength={12}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </label>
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
          <button className="rounded-lg bg-indigo-700 px-4 py-3 text-white">
            Save new password
          </button>
        )}
      </form>
    </main>
  );
}

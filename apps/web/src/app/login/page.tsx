"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, csrfFetch } from "../../lib/api";
import { existingSessionDestination, loginDestination } from "../../lib/auth-navigation";
import { workspaceApi } from "../../lib/crm-workspace";
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void workspaceApi.checkSession().then(async (valid) => {
      if (!active || !valid) return;
      try {
        const profile = await workspaceApi.currentUser();
        if (active) router.replace(existingSessionDestination(profile.data.role));
      } catch {
        if (active) router.replace("/dashboard");
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [router]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await csrfFetch(
        `${api}/api/auth/${mfaRequired ? "mfa/verify" : "login"}`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(mfaRequired ? { code } : { email, password }),
        },
      );
      const body = await response.json();
      if (!response.ok) {
        setError("Sign-in failed. Check your details and try again.");
        return;
      }
      if (body.mfaRequired) {
        setMfaRequired(true);
        return;
      }
      const signedInUser = body.data?.user ?? body.user;
      const returnTo = new URLSearchParams(window.location.search).get(
        "returnTo",
      );
      window.location.assign(loginDestination(signedInUser, returnTo));
    } catch {
      setError("The CRM API could not be reached.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="flex min-h-screen items-center justify-center px-5">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-widest text-indigo-700">
          CRM Workspace
        </p>
        <h1 className="mt-4 text-3xl font-semibold">
          {mfaRequired ? "Verify your identity" : "Welcome back"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {mfaRequired
            ? "Enter the code from your authenticator app."
            : "Sign in to your organization workspace."}
        </p>
        <form className="mt-7 space-y-4" onSubmit={submit}>
          {!mfaRequired ? (
            <>
              <label className="block text-sm font-medium">
                Email
                <input
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="block text-sm font-medium">
                Password
                <input
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <div className="text-right">
                <Link
                  className="text-sm text-indigo-700 hover:underline"
                  href="/forgot-password"
                >
                  Forgot password?
                </Link>
              </div>
            </>
          ) : (
            <label className="block text-sm font-medium">
              Authenticator or recovery code
              <input
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            disabled={busy}
            className="w-full rounded-lg bg-indigo-700 px-4 py-3 font-medium text-white disabled:opacity-50"
          >
            {busy
              ? "Please wait…"
              : mfaRequired
                ? "Verify and sign in"
                : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

"use client";
import Image from "next/image";
import { useEffect, useState } from "react";
import { WorkspaceError, workspaceApi } from "../../../../lib/crm-workspace";
import { api, csrfFetch } from "../../../../lib/api";
import { useConfirm, useToast, safeUserMessage } from "../../../../components/ui";

const input =
  "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const button =
  "rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#126b68] disabled:opacity-50";

export default function MfaPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const [enabled, setEnabled] = useState(false);
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      void csrfFetch(`${api}/api/auth/me`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((profile) => {
          if (active)
            setAuthorized(
              Boolean(
                profile?.permissions?.["security:mfa"] &&
                profile.permissions["security:mfa"] !== "NONE",
              ),
            );
        })
        .catch(() => {
          if (active) setAuthorized(false);
        });
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  async function refreshStatus() {
    try {
      const result = await workspaceApi.mfaStatus();
      setEnabled(Boolean(result.data?.enabled));
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not load security settings.",
      );
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const timer = window.setTimeout(() => void refreshStatus(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function beginSetup() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await workspaceApi.startMfa();
      setQr(String(result.data?.qrCode ?? ""));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not start setup.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function confirmSetup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await workspaceApi.confirmMfa(code);
      setRecoveryCodes(result.data?.recoveryCodes ?? []);
      setEnabled(true);
      setQr("");
      setMessage(
        "Authenticator enabled. Save your recovery codes somewhere safe.",
      );
    } catch (reason) {
      const status = reason instanceof WorkspaceError ? reason.status : 0;
      setError(
        status === 400
          ? "That code was not accepted. Check your authenticator and try again."
          : reason instanceof Error
            ? reason.message
            : "Could not confirm setup.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function disable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !(await confirm({ title: "Turn off MFA", description: "Turn off multi-factor authentication for this account?" }))) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await workspaceApi.disableMfa(password, code);
      setEnabled(false);
      setPassword("");
      setCode("");
      setMessage("Multi-factor authentication has been turned off.");
      toast({ title: "Multi-factor authentication has been turned off.", tone: "success" });
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not turn off MFA. Check your password and code."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  if (!authorized) return null;
  return (
    <main className="mx-auto max-w-4xl p-5 md:p-9">
      <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">
        ACCOUNT SECURITY
      </p>
      <h1 className="mt-1 text-3xl font-semibold">
        Multi-factor authentication
      </h1>
      <p className="mt-2 text-sm text-slate-500">
        Add a second step to help keep your account safe.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </p>
      )}
      {message && (
        <p
          role="status"
          className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          {message}
        </p>
      )}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-7">
        <div className="flex items-center gap-3">
          <span
            className={`grid size-11 place-items-center rounded-xl ${enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
          >
            {enabled ? "✓" : "◈"}
          </span>
          <div>
            <h2 className="font-semibold">Authenticator app</h2>
            <p className="text-sm text-slate-500">
              {loading
                ? "Checking your settings…"
                : enabled
                  ? "MFA is currently turned on."
                  : "MFA is not enabled yet."}
            </p>
          </div>
        </div>
        {!enabled && !qr && (
          <button
            disabled={busy || loading}
            onClick={() => void beginSetup()}
            className={`${button} mt-5`}
          >
            {busy ? "Preparing setup…" : "Set up authenticator"}
          </button>
        )}
        {qr && (
          <div className="mt-6 grid gap-6 md:grid-cols-[220px_1fr]">
            <div className="rounded-xl border bg-white p-3">
              <Image
                src={qr}
                alt="Scan this code with your authenticator app"
                width={200}
                height={200}
                unoptimized
                className="h-auto w-full"
              />
            </div>
            <form onSubmit={confirmSetup}>
              <h3 className="font-medium">Scan and confirm</h3>
              <p className="mt-1 text-sm text-slate-500">
                Scan the code with your authenticator app, then enter the
                current 6-digit code.
              </p>
              <label className="mt-4 block text-sm font-medium">
                Authenticator code
                <input
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className={input}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                />
              </label>
              <div className="mt-4 flex gap-2">
                <button disabled={busy} className={button}>
                  {busy ? "Checking…" : "Confirm setup"}
                </button>
                <button
                  type="button"
                  className="rounded-lg border px-4 py-2.5 text-sm"
                  onClick={() => {
                    setQr("");
                    setCode("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}
        {recoveryCodes.length > 0 && (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-semibold text-amber-900">
              Save your recovery codes
            </h3>
            <p className="mt-1 text-sm text-amber-800">
              Each code can be used once if you lose access to your
              authenticator.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {recoveryCodes.map((item) => (
                <code
                  key={item}
                  className="rounded bg-white px-2 py-2 text-center text-sm"
                >
                  {item}
                </code>
              ))}
            </div>
          </div>
        )}
      </section>
      {enabled && (
        <form
          onSubmit={disable}
          className="mt-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-7"
        >
          <h2 className="font-semibold">Turn off MFA</h2>
          <p className="mt-1 text-sm text-slate-500">
            Confirm with your password and an authenticator or recovery code.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Current password
              <input
                required
                type="password"
                autoComplete="current-password"
                className={input}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              Authenticator or recovery code
              <input
                required
                className={input}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          </div>
          <button
            disabled={busy}
            className="mt-4 rounded-lg border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50"
          >
            {busy ? "Updating…" : "Turn off MFA"}
          </button>
        </form>
      )}
    </main>
  );
}

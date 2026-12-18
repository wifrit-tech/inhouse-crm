"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, csrfFetch } from "../../../lib/api";

export default function SecurityPage() {
  const [canManageMfa, setCanManageMfa] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      void csrfFetch(`${api}/api/auth/me`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((profile) => {
          if (active)
            setCanManageMfa(
              Boolean(
                profile?.permissions?.["security:mfa"] &&
                profile.permissions["security:mfa"] !== "NONE",
              ),
            );
        })
        .catch(() => {
          if (active) setCanManageMfa(false);
        });
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return (
    <main className="mx-auto max-w-4xl p-5 md:p-9">
      <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">
        ACCOUNT
      </p>
      <h1 className="mt-1 text-3xl font-semibold">Security & sign-in</h1>
      <p className="mt-2 text-sm text-slate-500">
        Manage how you access your workspace.
      </p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {canManageMfa && (
          <Link
            href="/dashboard/security/mfa"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-teal-500"
          >
            <span className="grid size-10 place-items-center rounded-lg bg-teal-50 text-teal-700">
              ◈
            </span>
            <h2 className="mt-3 font-semibold">Multi-factor authentication</h2>
            <p className="mt-1 text-sm text-slate-500">
              Set up an authenticator app and manage recovery codes.
            </p>
            <span className="mt-4 inline-block text-sm font-semibold text-teal-700">
              Manage MFA →
            </span>
          </Link>
        )}
        <Link
          href="/forgot-password"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-teal-500"
        >
          <span className="grid size-10 place-items-center rounded-lg bg-amber-50 text-amber-700">
            ⌑
          </span>
          <h2 className="mt-3 font-semibold">Forgot your password?</h2>
          <p className="mt-1 text-sm text-slate-500">
            Request a secure reset link by email.
          </p>
          <span className="mt-4 inline-block text-sm font-semibold text-teal-700">
            Request reset link →
          </span>
        </Link>
      </div>
    </main>
  );
}

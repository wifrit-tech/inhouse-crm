"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, csrfFetch } from "../../../../lib/api";
export default function SecurityPage() {
  const [canManageMfa, setCanManageMfa] = useState(false);
  useEffect(() => {
    let active = true;
    void csrfFetch(`${api}/api/auth/me`, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((profile) => { if (active) setCanManageMfa(Boolean(profile?.permissions?.["security:mfa"] && profile.permissions["security:mfa"] !== "NONE")); })
      .catch(() => { if (active) setCanManageMfa(false); });
    return () => { active = false; };
  }, []);
  return (
    <main className="mx-auto max-w-4xl p-6 md:p-10">
      <h1 className="text-3xl font-semibold">Account security</h1>
      <p className="mt-2 text-slate-600">MFA setup and session controls.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {canManageMfa && <Link
          className="rounded border bg-white p-4 hover:border-indigo-400"
          href="/dashboard/security/mfa"
        >
          <strong>Multi-factor authentication</strong>
          <p className="mt-1 text-sm text-slate-600">
            Setup, confirm, disable, and recovery codes.
          </p>
        </Link>}
        <Link
          className="rounded border bg-white p-4 hover:border-indigo-400"
          href="/forgot-password"
        >
          <strong>Password reset request</strong>
          <p className="mt-1 text-sm text-slate-600">
            Send a reset link to the account email.
          </p>
        </Link>
        <Link
          className="rounded border bg-white p-4 hover:border-indigo-400"
          href="/accept-invite?token="
        >
          <strong>Accept invitation</strong>
          <p className="mt-1 text-sm text-slate-600">
            Paste an invitation link from email into this page.
          </p>
        </Link>
      </div>
      <p className="mt-6 text-sm text-slate-600">
        Login and MFA challenge are available at{" "}
        <Link className="underline" href="/login">
          /login
        </Link>
        .
      </p>
    </main>
  );
}

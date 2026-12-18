"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WorkspaceError, workspaceApi } from "../../../lib/crm-workspace";
export default function PlatformLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void workspaceApi.checkPlatformSession().then((valid) => {
      if (active && valid) router.replace("/platform/organizations");
    }).catch(() => {});
    return () => { active = false; };
  }, [router]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await workspaceApi.platformLogin(email, password);
      router.push("/platform/organizations");
    } catch (e) {
      setMessage(e instanceof WorkspaceError && e.status === 401 ? "Email or password wasn’t recognized." : e instanceof Error ? e.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-md p-6 py-16">
      <h1 className="text-2xl font-semibold">Platform administrator sign in</h1>
      <form className="mt-5 space-y-3" onSubmit={submit}>
        <label className="block text-sm">
          Email
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded border p-2"
          />
        </label>
        <label className="block text-sm">
          Password
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded border p-2"
          />
        </label>
        <button
          disabled={busy}
          className="rounded bg-indigo-700 px-4 py-2 text-white"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      {message && (
        <p className="mt-4 text-sm" role="status">
          {message}
        </p>
      )}
      <Link className="mt-5 inline-block text-sm underline" href="/dashboard">
        CRM dashboard
      </Link>
    </main>
  );
}

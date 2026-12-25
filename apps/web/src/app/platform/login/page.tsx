"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WorkspaceError, workspaceApi } from "../../../lib/crm-workspace";
import { Button, Input, safeUserMessage, useToast } from "../../../components/ui";
export default function PlatformLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    let active = true;
    void workspaceApi.checkPlatformSession().then((valid) => {
      if (active && valid) router.replace("/platform/organizations");
    }).catch(() => {});
    return () => { active = false; };
  }, [router]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await workspaceApi.platformLogin(email, password);
      toast({ title: "Signed in successfully.", tone: "success" });
      router.push("/platform/organizations");
    } catch (e) {
      const message = e instanceof WorkspaceError && e.status === 401 ? "Email or password wasn’t recognized." : safeUserMessage(e instanceof Error ? e.message : undefined, "Could not sign in.");
      setMessage(message);
      toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-md p-6 py-16">
      <h1 className="text-2xl font-semibold">Platform administrator sign in</h1>
      <form className="mt-5 space-y-3" onSubmit={submit}>
        <Input
            label="Email"
            required
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="p-2"
          />
        <Input
            label="Password"
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="p-2"
          />
        <Button type="submit" loading={busy}>Sign in</Button>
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

"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { workspaceApi, type PlatformOrganization } from "../../../lib/crm-workspace";
import { Button, ConfirmDialog, Input, Select, safeUserMessage, useToast } from "../../../components/ui";

type WorkspaceType = PlatformOrganization["workspaceType"];

export default function OrganizationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<PlatformOrganization[]>([]);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [workspaceTypeDrafts, setWorkspaceTypeDrafts] = useState<Record<string, WorkspaceType>>({});
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{ title: string; description: string; action: () => Promise<void> } | null>(null);
  const toast = useToast();
  const [sessionReady, setSessionReady] = useState(false);
  const [createWorkspaceType, setCreateWorkspaceType] = useState<WorkspaceType>("SAAS");
  const [form, setForm] = useState({
    name: "Sample organization",
    slug: "sample-organization",
    adminName: "Sample Admin",
    adminEmail: "admin@example.com",
  });

  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      setSessionReady(false);
      setItems([]);
      try {
        const valid = await workspaceApi.checkPlatformSession();
        if (valid) {
          if (active) setSessionReady(true);
        } else if (active && valid === false) router.replace("/platform/login");
      } catch {
        // A network or server failure does not invalidate the refresh session.
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === "crm:platform-logout") router.replace("/platform/login");
    };
    const onPageShow = () => void checkSession();
    void checkSession();
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("storage", onStorage);
    };
  }, [router]);

  async function load() {
    setBusy(true);
    try {
      const result = await workspaceApi.organizations();
      setMessage(result.message ?? "Organization list is up to date.");
      setMessageIsError(false);
      setWorkspaceTypeDrafts({});
      setItems(Array.isArray(result.data) ? result.data : []);
    } catch (error) {
      const text = safeUserMessage(error instanceof Error ? error.message : undefined, "Could not load organizations."); setMessage(text); toast({ title: text, tone: "error" });
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await workspaceApi.createOrganization({ ...form, workspaceType: createWorkspaceType });
      setMessage(result.message ?? "Organization created.");
      setMessageIsError(false);
      toast({ title: result.message ?? "Organization created.", tone: "success" });
      await load();
    } catch (error) {
      const text = safeUserMessage(error instanceof Error ? error.message : undefined, "Could not create organization."); setMessage(text); toast({ title: text, tone: "error" });
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(item: PlatformOrganization, status: "ACTIVE" | "SUSPENDED") {
    if (busy) return;
    setBusy(true);
    try {
      const result = await workspaceApi.setOrganizationStatus(item.id, status);
      setMessage(result.message ?? `Organization status changed to ${status.toLowerCase()}.`);
      setMessageIsError(false);
      toast({ title: result.message ?? `Organization status changed to ${status.toLowerCase()}.`, tone: "success" });
      await load();
    } catch (error) {
      const text = safeUserMessage(error instanceof Error ? error.message : undefined, "Could not update organization status."); setMessage(text); toast({ title: text, tone: "error" });
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  }

  async function changeWorkspaceType(item: PlatformOrganization) {
    const workspaceType = workspaceTypeDrafts[item.id] ?? item.workspaceType;
    if (workspaceType === item.workspaceType) {
      setMessage("Select a different workspace type before changing it.");
      setMessageIsError(true);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const result = await workspaceApi.setOrganizationWorkspaceType(item.id, workspaceType);
      setMessage(result.message ?? `Workspace type changed to ${workspaceType}.`);
      setMessageIsError(false);
      toast({ title: result.message ?? `Workspace type changed to ${workspaceType}.`, tone: "success" });
      await load();
    } catch (error) {
      const text = safeUserMessage(error instanceof Error ? error.message : undefined, "Could not change workspace type."); setMessage(text); toast({ title: text, tone: "error" });
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  }

  async function renewSession() {
    setBusy(true);
    try { const result = await workspaceApi.refreshPlatformSession(); setMessage(result.message ?? "Your platform session is renewed."); }
    catch (error) { const text = safeUserMessage(error instanceof Error ? error.message : undefined, "Please sign in again to continue."); setMessage(text); toast({ title: text, tone: "error" }); }
    finally { setBusy(false); }
  }

  async function logout() {
    try {
      await workspaceApi.platformLogout();
      setItems([]);
      localStorage.setItem("crm:platform-logout", String(Date.now()));
      router.replace("/platform/login");
    } catch (error) {
      const text = safeUserMessage(error instanceof Error ? error.message : undefined, "Could not sign out."); setMessage(text); toast({ title: text, tone: "error" });
    }
  }

  if (!sessionReady) return <main className="min-h-screen" aria-busy="true" />;
  return (
    <main className="mx-auto max-w-5xl p-6 md:p-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Platform organizations</h1>
        <div className="flex gap-2">
          <button
            disabled={busy}
            onClick={() => void load()}
            className="rounded border px-3 py-2"
          >
            {busy ? "Loading…" : "Load organizations"}
          </button>
          <button
            disabled={busy}
            onClick={() => void renewSession()}
            className="rounded border px-3 py-2"
          >
            Renew session
          </button>
          <Button type="button" variant="secondary" onClick={() => setConfirmation({ title: "Sign out", description: "Sign out platform administrator?", action: logout })}>Logout</Button>
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        Requires a separate platform administrator session; this is not an
        organization user role.
      </p>
      <section className="mt-6 rounded border p-4">
        <h2 className="font-semibold">Create organization</h2>
        <form onSubmit={(event) => { event.preventDefault(); setConfirmation({ title: "Create organization", description: "Create this organization and its initial administrator?", action: create }); }} className="mt-3 grid gap-3 sm:grid-cols-2">
          {Object.entries(form).map(([key, value]) => (
            <Input
                key={key}
                label={key === "adminEmail" ? "Administrator email" : key === "adminName" ? "Administrator name" : key === "name" ? "Organization name" : "Organization slug"}
                type={key === "adminEmail" ? "email" : "text"}
                required
                value={value}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    [key]: event.target.value,
                  }))
                }
                className="p-2"
              />
          ))}
          <Select
              label="Workspace type"
              value={createWorkspaceType}
              onChange={(event) => setCreateWorkspaceType(event.target.value as WorkspaceType)}
              className="p-2"
            >
              <option value="SAAS">SAAS</option>
              <option value="INTERNAL">INTERNAL</option>
            </Select>
          <Button type="submit" loading={busy} className="sm:col-span-2">Create</Button>
        </form>
      </section>
      <section className="mt-6 rounded border p-4">
        <h2 className="font-semibold">Organizations</h2>
        {items.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            {busy
              ? "Loading…"
              : "No organizations loaded. Use Load organizations or sign in as a platform administrator."}
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded bg-slate-50 p-3"
              >
                <div>
                  <p className="font-medium">{item.name}</p>
                  <p className="text-xs text-slate-600">
                    {item.slug} · {item.status} · {item.workspaceType} · {item.id}
                  </p>
                </div>
                <div className="flex gap-2">
                  <label className="sr-only" htmlFor={`workspace-type-${item.id}`}>Workspace type for {item.name}</label>
                  <select
                    id={`workspace-type-${item.id}`}
                    aria-label={`Workspace type for ${item.name}`}
                    value={workspaceTypeDrafts[item.id] ?? item.workspaceType}
                    disabled={busy}
                    onChange={(event) => setWorkspaceTypeDrafts((current) => ({ ...current, [item.id]: event.target.value as WorkspaceType }))}
                    className="rounded border px-2 py-1.5 text-sm"
                  >
                    <option value="SAAS">SAAS</option>
                    <option value="INTERNAL">INTERNAL</option>
                  </select>
                  <Button
                    type="button"
                    disabled={busy || (workspaceTypeDrafts[item.id] ?? item.workspaceType) === item.workspaceType}
                    variant="secondary"
                    onClick={() => setConfirmation({ title: "Change workspace type", description: `Change ${item.name} from ${item.workspaceType} to ${workspaceTypeDrafts[item.id] ?? item.workspaceType}? ${((workspaceTypeDrafts[item.id] ?? item.workspaceType) === "SAAS") ? "Study Abroad module access and permissions will be disabled for this organization. Existing grants may remain stored but will not be usable." : "Study Abroad module access will be enabled. Only one INTERNAL workspace is allowed."}`, action: () => changeWorkspaceType(item) })}
                  >
                    Change workspace type
                  </Button>
                  <Button
                    type="button"
                    disabled={busy}
                    variant="secondary"
                    onClick={() => setConfirmation({ title: "Activate organization", description: `Set ${item.name} to ACTIVE?`, action: () => setStatus(item, "ACTIVE") })}
                  >
                    Activate
                  </Button>
                  <Button
                    type="button"
                    disabled={busy}
                    variant="danger"
                    onClick={() => setConfirmation({ title: "Suspend organization", description: `Set ${item.name} to SUSPENDED?`, action: () => setStatus(item, "SUSPENDED") })}
                  >
                    Suspend
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      {message && (
        <pre role={messageIsError ? "alert" : "status"} className={`mt-4 whitespace-pre-wrap break-words rounded p-3 text-xs ${messageIsError ? "bg-red-50 text-red-800" : "bg-slate-100"}`}>
          {message}
        </pre>
      )}
      <ConfirmDialog open={Boolean(confirmation)} onClose={() => setConfirmation(null)} onConfirm={() => { const action = confirmation?.action; setConfirmation(null); if (action) void action(); }} title={confirmation?.title ?? "Confirm action"} description={confirmation?.description ?? "Continue with this action?"} loading={busy} />
      <Link
        href="/platform/login"
        className="mt-4 inline-block text-sm underline"
      >
        Platform login
      </Link>
    </main>
  );
}

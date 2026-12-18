"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { workspaceApi, type PlatformOrganization } from "../../../lib/crm-workspace";

type WorkspaceType = PlatformOrganization["workspaceType"];

export default function OrganizationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<PlatformOrganization[]>([]);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [workspaceTypeDrafts, setWorkspaceTypeDrafts] = useState<Record<string, WorkspaceType>>({});
  const [busy, setBusy] = useState(false);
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
      setMessage(error instanceof Error ? error.message : "Request failed");
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !window.confirm("Create this organization and its initial administrator?")
    )
      return;
    setBusy(true);
    try {
      const result = await workspaceApi.createOrganization({ ...form, workspaceType: createWorkspaceType });
      setMessage(result.message ?? "Organization created.");
      setMessageIsError(false);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed");
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(item: PlatformOrganization, status: "ACTIVE" | "SUSPENDED") {
    if (!window.confirm(`Set ${item.name} to ${status}?`)) return;
    setBusy(true);
    try {
      const result = await workspaceApi.setOrganizationStatus(item.id, status);
      setMessage(result.message ?? `Organization status changed to ${status.toLowerCase()}.`);
      setMessageIsError(false);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed");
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
    const effect = workspaceType === "SAAS"
      ? "Study Abroad module access and permissions will be disabled for this organization. Existing grants may remain stored but will not be usable."
      : "Study Abroad module access will be enabled. Only one INTERNAL workspace is allowed.";
    if (!window.confirm(`Change ${item.name} from ${item.workspaceType} to ${workspaceType}? ${effect}`)) return;
    setBusy(true);
    try {
      const result = await workspaceApi.setOrganizationWorkspaceType(item.id, workspaceType);
      setMessage(result.message ?? `Workspace type changed to ${workspaceType}.`);
      setMessageIsError(false);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed");
      setMessageIsError(true);
    } finally {
      setBusy(false);
    }
  }

  async function renewSession() {
    setBusy(true);
    try { const result = await workspaceApi.refreshPlatformSession(); setMessage(result.message ?? "Your platform session is renewed."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Please sign in again to continue."); }
    finally { setBusy(false); }
  }

  async function logout() {
    if (!window.confirm("Sign out platform administrator?")) return;
    try {
      await workspaceApi.platformLogout();
      setItems([]);
      localStorage.setItem("crm:platform-logout", String(Date.now()));
      router.replace("/platform/login");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed");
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
          <button
            onClick={() => void logout()}
            className="rounded border px-3 py-2"
          >
            Logout
          </button>
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        Requires a separate platform administrator session; this is not an
        organization user role.
      </p>
      <section className="mt-6 rounded border p-4">
        <h2 className="font-semibold">Create organization</h2>
        <form onSubmit={create} className="mt-3 grid gap-3 sm:grid-cols-2">
          {Object.entries(form).map(([key, value]) => (
            <label className="text-sm" key={key}>
              {key}
              <input
                required
                value={value}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    [key]: event.target.value,
                  }))
                }
                className="mt-1 w-full rounded border p-2"
              />
            </label>
          ))}
          <label className="text-sm">
            Workspace type
            <select
              value={createWorkspaceType}
              onChange={(event) => setCreateWorkspaceType(event.target.value as WorkspaceType)}
              className="mt-1 w-full rounded border p-2"
            >
              <option value="SAAS">SAAS</option>
              <option value="INTERNAL">INTERNAL</option>
            </select>
          </label>
          <button
            disabled={busy}
            className="rounded bg-indigo-700 px-4 py-2 text-white sm:col-span-2"
          >
            Create
          </button>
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
                  <button
                    disabled={busy || (workspaceTypeDrafts[item.id] ?? item.workspaceType) === item.workspaceType}
                    onClick={() => void changeWorkspaceType(item)}
                    className="rounded border px-3 py-1.5 text-sm"
                  >
                    Change workspace type
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void setStatus(item, "ACTIVE")}
                    className="rounded border px-3 py-1.5 text-sm"
                  >
                    Activate
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void setStatus(item, "SUSPENDED")}
                    className="rounded border px-3 py-1.5 text-sm"
                  >
                    Suspend
                  </button>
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
      <Link
        href="/platform/login"
        className="mt-4 inline-block text-sm underline"
      >
        Platform login
      </Link>
    </main>
  );
}

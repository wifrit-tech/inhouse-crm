"use client";

import { useCallback, useEffect, useState } from "react";
import { workspaceApi, type RoleData } from "../../../lib/crm-workspace";
import { safeUserMessage, useToast } from "../../../components/ui";

type RoleEntry = RoleData["permissions"][number];

const MODULE_ORDER = [
  "leads",
  "students",
  "payments",
  "applications",
  "documents",
  "batches",
  "colleges",
  "lookups",
  "reports",
  "users",
  "roles",
  "security",
  "audit",
  "contacts",
  "companies",
  "deals",
  "tasks",
];

const MODULE_TITLES: Record<string, string> = {
  leads: "Leads",
  students: "Students",
  payments: "Payments",
  applications: "Applications",
  documents: "Documents",
  batches: "Batches",
  colleges: "Colleges",
  lookups: "Lookups",
  reports: "Reports",
  users: "Employees",
  roles: "Roles",
  security: "Security",
  audit: "Audit",
  contacts: "Contacts",
  companies: "Companies",
  deals: "Deals",
  tasks: "Tasks",
};

const ACTION_LABELS: Record<string, string> = {
  read: "View",
  write: "Manage",
  create: "Create",
  update: "Update",
  assign: "Assign",
  "mark-lost": "Mark lost",
  import: "Import",
  export: "Export",
  manage: "Manage",
  mfa: "Manage MFA",
  sessions: "Manage sessions",
};

const permissionLabel = (permission: string) => {
  const [module, action = ""] = permission.split(":");
  const actionText =
    ACTION_LABELS[action] ??
    action
      .replaceAll("-", " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  return `${actionText} ${(MODULE_TITLES[module] ?? module).toLowerCase()}`;
};

const roleLabel = (role: string) =>
  role
    .replace(/^CRM_/, "")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

const groupedPermissions = (
  entries: { permission: string; scope: string }[],
  role: string,
) => {
  const groups = new Map<string, string[]>();
  for (const entry of entries) {
    if (
      entry.permission === "roles:manage" &&
      role !== "CRM_ORGANIZATION_ADMIN"
    )
      continue;
    const moduleName = entry.permission.split(":")[0] ?? "other";
    const current = groups.get(moduleName) ?? [];
    current.push(entry.permission);
    groups.set(moduleName, current);
  }
  return [...groups.entries()].sort(([a], [b]) => {
    const left = MODULE_ORDER.indexOf(a);
    const right = MODULE_ORDER.indexOf(b);
    return (left === -1 ? 99 : left) - (right === -1 ? 99 : right);
  });
};

export default function RolesAndPermissionsPage() {
  const toast = useToast();
  const [roles, setRoles] = useState<RoleEntry[]>([]);
  const [selectedRole, setSelectedRole] = useState("");
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRoles = useCallback(async () => {
    const result = await workspaceApi.roles();
    const loaded = (result.data?.permissions ?? []).map((entry) => ({
      ...entry,
      permissions: entry.permissions.filter(
        (permission) =>
          permission.permission !== "roles:manage" ||
          entry.role === "CRM_ORGANIZATION_ADMIN",
      ),
    }));
    setRoles(loaded);
    setDraft(
      Object.fromEntries(
        loaded.map((entry) => [
          entry.role,
          entry.permissions
            .filter((permission) => permission.scope !== "NONE")
            .map((permission) => permission.permission),
        ]),
      ),
    );
    setSelectedRole((current) => current || loaded[0]?.role || "");
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => void loadRoles()
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load role permissions.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      }), 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [loadRoles]);

  const selected = roles.find((entry) => entry.role === selectedRole);
  const selectedPermissions = draft[selectedRole] ?? [];
  const groups = selected ? groupedPermissions(selected.permissions, selected.role) : [];

  const togglePermission = (permission: string) => {
    setNotice("");
    setDraft((current) => {
      const permissions = current[selectedRole] ?? [];
      return {
        ...current,
        [selectedRole]: permissions.includes(permission)
          ? permissions.filter((item) => item !== permission)
          : [...permissions, permission],
      };
    });
  };

  const toggleGroup = (permissions: string[]) => {
    setNotice("");
    setDraft((current) => {
      const existing = current[selectedRole] ?? [];
      const allSelected = permissions.every((permission) =>
        existing.includes(permission),
      );
      return {
        ...current,
        [selectedRole]: allSelected
          ? existing.filter((permission) => !permissions.includes(permission))
          : [...new Set([...existing, ...permissions])],
      };
    });
  };

  async function save() {
    if (!selectedRole) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await workspaceApi.updateRoleGrants(
        selectedRole,
        selectedPermissions.map((permission) => ({ permission, scope: "ALL" })),
      );
      await loadRoles();
      setNotice(`Permissions saved for ${roleLabel(selectedRole)}.`);
      toast({ title: `Permissions saved for ${roleLabel(selectedRole)}.`, tone: "success" });
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not save role permissions."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl p-5 md:p-9">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">
            ADMIN
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Roles &amp; permissions
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Choose a role, then tick the modules it can use. Changes apply to
            everyone with that role after saving.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      {loading ? (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
          Loading roles…
        </div>
      ) : roles.length === 0 ? (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <p className="font-medium text-slate-700">No roles to manage</p>
          <p className="mt-1 text-sm text-slate-500">
            Only the organization administrator can manage roles.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-[240px_1fr]">
          <section className="h-fit rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-[.12em] text-slate-500">
              Roles
            </p>
            <div className="space-y-1">
              {roles.map((entry) => (
                <button
                  key={entry.role}
                  type="button"
                  onClick={() => {
                    setSelectedRole(entry.role);
                    setNotice("");
                    setError("");
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition-colors ${
                    selectedRole === entry.role
                      ? "bg-teal-50 font-semibold text-teal-800"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span>{roleLabel(entry.role)}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    {(draft[entry.role] ?? []).length}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-lg font-semibold">
                  {selected ? roleLabel(selected.role) : "Role"}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {selectedPermissions.length} permission
                  {selectedPermissions.length === 1 ? "" : "s"} selected
                </p>
              </div>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving || !selectedRole}
                className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#126b68] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save permissions"}
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {groups.map(([module, permissions]) => {
                const allSelected = permissions.every((permission) =>
                  selectedPermissions.includes(permission),
                );
                return (
                  <div key={module} className="px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-800">
                        {MODULE_TITLES[module] ?? module}
                      </h3>
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-500">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={() => toggleGroup(permissions)}
                          className="cursor-pointer accent-teal-600"
                        />
                        Select all
                      </label>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {permissions.map((permission) => (
                        <label
                          key={permission}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                            selectedPermissions.includes(permission)
                              ? "border-teal-200 bg-teal-50 font-medium text-teal-800"
                              : "border-slate-200 text-slate-600 hover:border-teal-200 hover:bg-slate-50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selectedPermissions.includes(permission)}
                            onChange={() => togglePermission(permission)}
                            className="cursor-pointer accent-teal-600"
                          />
                          <span>{permissionLabel(permission)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

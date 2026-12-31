"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, LayoutDashboard, Mail, Pencil, Trash2, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Input, Select } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/ToastProvider";
import { orgApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { isOrgAdmin } from "@/lib/nav-access";
import type { EmployeeOptions, EmployeeRecord, ManagedEmployee } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { AddEmployeeModal } from "./AddEmployeeModal";
import { DeleteEmployeeModal, EditEmployeeModal, ResetPasswordModal } from "./EmployeeDialogs";
import { EmployeeDashboardDrawer } from "./EmployeeDashboardDrawer";
import { errorText, roleLabel, userTypeName } from "./employee-labels";

const NO_FILTERS = { search: "", type: "", status: "" };
const NO_OPTIONS: EmployeeOptions = { roles: [], customRoles: [], departments: [], permissions: [], superiors: [], branches: [], canViewPasswords: false };
/** A shown password hides itself, so it does not stay on an unattended screen. */
const PASSWORD_SHOWN_MS = 30_000;
type Dialog = { kind: "edit" | "password" | "delete" | "dashboard"; employee: ManagedEmployee };

const IconButton = ({ label, tooltip = label, onClick, danger, children }: { label: string; tooltip?: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) => (
  <button
    type="button"
    aria-label={label}
    title={tooltip}
    onClick={onClick}
    className={cn("rounded-lg p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink", danger && "text-rose-600 hover:bg-rose-50 hover:text-rose-700")}
  >
    {children}
  </button>
);

export function EmployeesTab({ version, onCount, onChanged, onAccess }: {
  /** Reads the list again when it changes. */
  version: number;
  onCount: (count: number) => void;
  onChanged: () => void;
  /** Only for the Organization Admin. */
  onAccess?: (employee: EmployeeRecord) => void;
}) {
  const toast = useToast();
  const { session } = useAuth();
  const isAdmin = isOrgAdmin(session);
  const [draft, setDraft] = useState(NO_FILTERS);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [rows, setRows] = useState<ManagedEmployee[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState(NO_OPTIONS);
  const optionsLoaded = options.departments.length > 0;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [shown, setShown] = useState<{ id: string; password: string } | null>(null);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const { items, meta } = unwrapList<ManagedEmployee>(await orgApi.managedEmployees({
        page,
        limit: pageSize,
        search: filters.search || undefined,
        type: filters.type || undefined,
        status: filters.status || undefined,
      }));
      if (!run.isCurrent()) return;
      const count = Number(meta?.total ?? items.length);
      setRows(items);
      setTotal(count);
      if (!filters.search && !filters.type && !filters.status) onCount(count);
      const lastPage = Math.max(1, Math.ceil(count / pageSize));
      if (page > lastPage) setPage(lastPage);
    } catch (error) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Could not load employees", errorText(error));
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
    // `version` is here only to read the list again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, filters, version, onCount, toast]);
  const reload = useLiveData(load);

  const loadOptions = useCallback(() => {
    orgApi.employeeOptions()
      .then((response) => setOptions(unwrapData<EmployeeOptions>(response)))
      .catch((error) => toast.error("Could not load the departments and branches", errorText(error)));
  }, [toast]);
  useEffect(loadOptions, [loadOptions, version]);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), PASSWORD_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const changed = useCallback(() => {
    setShown(null);
    void reload();
    // A new, renamed or deactivated employee changes the list of superiors.
    loadOptions();
    onChanged();
  }, [reload, loadOptions, onChanged]);
  const close = useCallback(() => setDialog(null), []);
  const closeAdd = useCallback(() => setAdding(false), []);

  const applyFilters = (next: typeof NO_FILTERS) => {
    setDraft(next);
    setFilters({ ...next, search: next.search.trim() });
    setPage(1);
  };

  const toggleStatus = async (employee: ManagedEmployee) => {
    const activate = employee.status !== "ACTIVE";
    setBusyId(employee.id);
    try {
      await orgApi.setEmployeeStatus(employee.id, activate ? "ACTIVE" : "INACTIVE");
      toast.success(activate ? "Employee activated" : "Employee deactivated", activate ? undefined : `${employee.name} has been signed out.`);
      changed();
    } catch (error) {
      toast.error("Could not change the status", errorText(error));
    } finally {
      setBusyId("");
    }
  };

  const showPassword = async (employee: ManagedEmployee) => {
    setBusyId(employee.id);
    try {
      const { password } = unwrapData<{ password: string }>(await orgApi.revealEmployeePassword(employee.id));
      setShown({ id: employee.id, password });
    } catch (error) {
      toast.error("Could not show the password", errorText(error));
    } finally {
      setBusyId("");
    }
  };

  const sendLogin = async (employee: ManagedEmployee) => {
    setBusyId(employee.id);
    try {
      await orgApi.sendEmployeeLogin(employee.id);
      toast.success("Login details sent", `Sent to ${employee.email}.`);
    } catch (error) {
      toast.error("Could not send the login details", errorText(error));
    } finally {
      setBusyId("");
    }
  };

  const columns: Column<ManagedEmployee>[] = [
    { key: "index", header: "#", render: (_row, index) => (page - 1) * pageSize + index + 1 },
    { key: "id", header: "ID", render: (r) => <span className="font-medium tabular-nums">{r.employeeNumber ?? "—"}</span> },
    {
      key: "designation",
      header: "Designation",
      render: (r) => (
        <div className="whitespace-nowrap">
          <p>{r.designation || "—"}</p>
          <p className="text-xs text-ink-muted">{userTypeName(r)}</p>
        </div>
      ),
    },
    {
      key: "name",
      header: "Name",
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="font-medium">{r.name}</p>
          {r.phone && <p className="text-xs text-ink-muted">{r.phone}</p>}
        </div>
      ),
    },
    { key: "username", header: "Username", render: (r) => r.email },
    {
      key: "password",
      header: "Password",
      render: (r) => {
        const visible = shown?.id === r.id;
        const mustReset = isAdmin && options.canViewPasswords && r.canControl && !r.passwordSaved;
        return (
          <div className="flex items-center gap-1 whitespace-nowrap">
            {mustReset
              ? <span className="text-xs text-ink-muted">Reset to view</span>
              : <span className="font-mono text-xs">{visible ? shown.password : "••••••••"}</span>}
            {isAdmin && r.passwordSaved && (
              <IconButton
                label={visible ? `Hide the password of ${r.name}` : `Show the password of ${r.name}`}
                tooltip={visible ? "Hide Password" : "Show Password"}
                onClick={() => (visible ? setShown(null) : busyId ? undefined : void showPassword(r))}
              >
                {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </IconButton>
            )}
            {r.canControl && (
              <IconButton label={`Reset the password of ${r.name}`} tooltip="Reset Password" onClick={() => setDialog({ kind: "password", employee: r })}>
                <KeyRound className="h-4 w-4" />
              </IconButton>
            )}
          </div>
        );
      },
    },
    { key: "branch", header: "Branch", render: (r) => r.branches.map(({ name }) => name).join(", ") || "—" },
    {
      key: "access",
      header: "Access",
      render: (r) =>
        onAccess && r.canControl
          ? <Button size="sm" variant="soft" onClick={() => onAccess({ ...r, customRole: r.customRole && { ...r.customRole, code: "" } })}>Access</Button>
          : "—",
    },
    {
      key: "status",
      header: "Status",
      render: (r) => {
        if (r.status === "INVITED") return <StatusBadge status="INVITED" />;
        const active = r.status === "ACTIVE";
        return (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <button
              type="button"
              role="switch"
              aria-checked={active}
              aria-label={`${r.name} is ${active ? "active" : "inactive"}`}
              disabled={!r.canControl || Boolean(busyId)}
              onClick={() => void toggleStatus(r)}
              className={cn("relative h-5 w-9 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50", active ? "bg-emerald-500" : "bg-slate-300")}
            >
              <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", active && "translate-x-4")} />
            </button>
            <span className="text-xs text-ink-secondary">{active ? "Active" : "Inactive"}</span>
          </div>
        );
      },
    },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <div className="flex items-center gap-1">
          <IconButton label={`View dashboard of ${r.name}`} onClick={() => setDialog({ kind: "dashboard", employee: r })}><LayoutDashboard className="h-4 w-4" /></IconButton>
          {r.canEdit && <IconButton label={`Edit ${r.name}`} onClick={() => setDialog({ kind: "edit", employee: r })}><Pencil className="h-4 w-4" /></IconButton>}
          {r.canSendLogin && <IconButton label={`Resend login details to ${r.name}`} tooltip="Resend login details" onClick={() => (busyId ? undefined : void sendLogin(r))}><Mail className="h-4 w-4" /></IconButton>}
          {r.canControl && <IconButton danger label={`Delete ${r.name}`} onClick={() => setDialog({ kind: "delete", employee: r })}><Trash2 className="h-4 w-4" /></IconButton>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          applyFilters(draft);
        }}
      >
        <div className="min-w-[220px] flex-1">
          <Input label="Search" placeholder="Name, ID, mobile or username" maxLength={200} value={draft.search} onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))} />
        </div>
        <div className="w-48">
          <Select
            label="User Type"
            placeholder="All types"
            value={draft.type}
            onChange={(e) => setDraft((d) => ({ ...d, type: e.target.value }))}
            options={[
              ...options.roles.map((role) => ({ value: `role:${role}`, label: roleLabel(role) })),
              ...options.customRoles.map(({ id, name }) => ({ value: `custom:${id}`, label: name })),
            ]}
          />
        </div>
        <div className="w-36">
          <Select
            label="Status"
            placeholder="All statuses"
            value={draft.status}
            onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}
            options={[{ value: "ACTIVE", label: "Active" }, { value: "INACTIVE", label: "Inactive" }, { value: "INVITED", label: "Invited" }]}
          />
        </div>
        <Button type="submit">Filter</Button>
        <Button variant="secondary" onClick={() => applyFilters(NO_FILTERS)}>Reset</Button>
        <Button variant="soft" icon={<UserPlus className="h-4 w-4" />} disabled={!optionsLoaded} onClick={() => setAdding(true)}>Add Employee</Button>
      </form>

      {isAdmin && optionsLoaded && !options.canViewPasswords && (
        <p className="text-xs text-ink-muted">Passwords cannot be viewed or sent again, because password saving is not set up on the server.</p>
      )}
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} loading={loading} emptyTitle="No employees found" emptyDescription="Try other filters, or press Reset." />
      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={setPage}
        onPageSize={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />

      {adding && <AddEmployeeModal options={options} onClose={closeAdd} onSaved={changed} />}
      {dialog?.kind === "edit" && <EditEmployeeModal employee={dialog.employee} options={options} onClose={close} onSaved={changed} />}
      {dialog?.kind === "password" && <ResetPasswordModal employee={dialog.employee} onClose={close} onSaved={changed} />}
      {dialog?.kind === "delete" && <DeleteEmployeeModal employee={dialog.employee} onClose={close} onSaved={changed} />}
      {dialog?.kind === "dashboard" && <EmployeeDashboardDrawer employee={dialog.employee} onClose={close} />}
    </div>
  );
}

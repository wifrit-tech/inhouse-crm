"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Shield, Trash2, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import {
  BranchAreasModal,
  BranchEditModal,
  BranchTeamModal,
  CollegeEditModal,
  CollegeEmployeesModal,
  EmployeePermissionsModal,
} from "@/features/organization/OrgModals";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { Input, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { authApi, orgApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { hasAnyPermission, isOrgAdmin } from "@/lib/nav-access";
import type { BranchRecord, BuiltInRolePermissions, CollegeRecord, EmployeeRecord, FieldBindingRecord, LookupItem, RoleRecord } from "@/lib/types";

const FIELD_KEYS = [
  "student.status",
  "student.ticket_status",
  "student_document.doc_type",
  "student_document.status",
  "student_document.translation_status",
  "college_application.status",
  "college_application.exam_type",
  "college_application.exam_mode",
  "college_application.exam_status",
  "college_application.invitation_status",
  "college_application.visa_status",
  "document_movement.doc_type",
  "document_movement.condition",
  "batch.status",
  "batch_student.status",
];

const ASSIGNABLE_SAAS = ["SALES_MANAGER", "SALES_REPRESENTATIVE", "CRM_ANALYST", "SUPPORT_AGENT"];
const ASSIGNABLE_INTERNAL = ["COUNSELLOR", "ACCOUNTS", "ADMISSION", "BATCH"];
const SCOPES = ["ALL", "TEAM", "SELF", "NONE"] as const;
type Scope = (typeof SCOPES)[number];

/** Drops the button column for users who cannot change these rows. */
const withActions = <T,>(columns: Column<T>[], allowed: boolean) =>
  allowed ? columns : columns.filter((column) => column.key !== "actions");

export default function OrganizationPage() {
  const toast = useToast();
  const auth = useAuth();
  const { session, can } = auth;
  const isAdmin = isOrgAdmin(session);
  const canManageBranches = can("branches:manage");
  // The API accepts college changes only with organization-wide access.
  const canManageColleges = isAdmin || session?.permissions?.["colleges:manage"] === "ALL";
  const canManageLookups = can("lookups:manage");
  const [selectedTab, setTab] = useState("branches");
  const [saving, setSaving] = useState(false);

  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [states, setStates] = useState<Array<{ id: string; name: string }>>([]);
  const [branchEmployees, setBranchEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [bindings, setBindings] = useState<FieldBindingRecord[]>([]);
  const [fbKey, setFbKey] = useState(FIELD_KEYS[0]);
  const [fbCategory, setFbCategory] = useState("");

  const [editBranch, setEditBranch] = useState<BranchRecord | null>(null);
  const [teamBranch, setTeamBranch] = useState<BranchRecord | null>(null);
  const [areasBranch, setAreasBranch] = useState<BranchRecord | null>(null);
  const [editCollege, setEditCollege] = useState<CollegeRecord | null>(null);
  const [collegeEmpFor, setCollegeEmpFor] = useState<CollegeRecord | null>(null);
  const [permEmployee, setPermEmployee] = useState<EmployeeRecord | null>(null);
  const [editLookup, setEditLookup] = useState<LookupItem | null>(null);
  const [lkCode, setLkCode] = useState("");
  const [lkLabel, setLkLabel] = useState("");
  const [lkSort, setLkSort] = useState("");
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [grantsDraft, setGrantsDraft] = useState<Record<string, Scope>>({});
  const [assignUserId, setAssignUserId] = useState("");
  const [colleges, setColleges] = useState<CollegeRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [availablePerms, setAvailablePerms] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState<RoleRecord | null>(null);
  const [lookups, setLookups] = useState<LookupItem[]>([]);

  // Modals
  const [branchOpen, setBranchOpen] = useState(false);
  const [bName, setBName] = useState("");
  const [bState, setBState] = useState("");
  const [bCity, setBCity] = useState("");

  const [collegeOpen, setCollegeOpen] = useState(false);
  const [cName, setCName] = useState("");
  const [cCity, setCCity] = useState("");
  const [cCountry, setCCountry] = useState("");

  const [inviteOpen, setInviteOpen] = useState(false);
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState("");

  const [roleOpen, setRoleOpen] = useState(false);
  const [rName, setRName] = useState("");
  const [rCode, setRCode] = useState("");
  const [rDesc, setRDesc] = useState("");

  const [lookupOpen, setLookupOpen] = useState(false);
  const [lCat, setLCat] = useState("");
  const [lCode, setLCode] = useState("");
  const [lLabel, setLLabel] = useState("");

  const loadAll = useCallback(async () => {
    orgApi.branches().then((r) => setBranches(unwrapList<BranchRecord>(r).items)).catch(() => {});
    orgApi
      .branchesRef()
      .then((r) => {
        const d = unwrapData<{ states?: Array<{ id: string; name: string }>; employees?: Array<{ id: string; name: string }> }>(r);
        setStates(d?.states || []);
        setBranchEmployees(d?.employees || []);
      })
      .catch(() => {});
    orgApi.fieldBindings().then((r) => setBindings(unwrapList<FieldBindingRecord>(r).items)).catch(() => {});
    orgApi.colleges({ includeInactive: true }).then((r) => setColleges(unwrapList<CollegeRecord>(r).items)).catch(() => {});
    orgApi.employees({ page: 1, limit: 50 }).then((r) => setEmployees(unwrapList<EmployeeRecord>(r).items)).catch(() => {});
    orgApi
      .roles()
      .then((r) => {
        const d = unwrapData<{ customRoles?: RoleRecord[]; permissions?: BuiltInRolePermissions[] }>(r);
        const list = d?.customRoles || [];
        setRoles(list);
        const perms = new Set<string>();
        (d?.permissions || []).forEach((g) => (g.permissions || []).forEach((p) => perms.add(p.permission)));
        setAvailablePerms([...perms]);
        if (list.length > 0) setSelectedRole((prev) => list.find((x) => x.id === prev?.id) || list[0]);
      })
      .catch(() => {});
    orgApi.lookups({ includeInactive: true }).then((r) => setLookups(unwrapList<LookupItem>(r).items)).catch(() => {});
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selectedRole) {
      setGrantsDraft({});
      return;
    }
    const draft: Record<string, Scope> = {};
    const permList = availablePerms.length ? availablePerms : (selectedRole.grants || []).map((g) => g.permission);
    permList.forEach((perm) => {
      draft[perm] = ((selectedRole.grants || []).find((g) => g.permission === perm)?.scope || "NONE") as Scope;
    });
    setGrantsDraft(draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRole, availablePerms.join(",")]);

  const branchCols: Column<BranchRecord>[] = [
    { key: "name", header: "Branch", render: (r) => <span className="font-medium">{r.branchName}</span> },
    { key: "city", header: "City", render: (r) => r.city || "—" },
    { key: "state", header: "State", render: (r) => r.state?.name || states.find((s) => s.id === r.stateId)?.name || "—" },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.isActive === false ? "INACTIVE" : "ACTIVE"} /> },
    {
      key: "actions",
      header: "Action",
      render: (r) => (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); setEditBranch(r); }}>Edit</Button>
          <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); setTeamBranch(r); }}>Team</Button>
          <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); setAreasBranch(r); }}>Areas</Button>
        </div>
      ),
    },
  ];

  const collegeCols: Column<CollegeRecord>[] = [
    { key: "name", header: "College", render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "city", header: "City", render: (r) => r.city || "—" },
    { key: "country", header: "Country", render: (r) => r.country || "—" },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.isActive === false ? "INACTIVE" : "ACTIVE"} /> },
    {
      key: "actions",
      header: "Action",
      render: (r) => (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); setEditCollege(r); }}>Edit</Button>
          {isAdmin && <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); setCollegeEmpFor(r); }}>Employees</Button>}
        </div>
      ),
    },
  ];

  const empCols: Column<EmployeeRecord>[] = [
    {
      key: "name",
      header: "Employee",
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="text-xs text-ink-muted">{r.email}</p>
        </div>
      ),
    },
    { key: "role", header: "Role", render: (r) => <Badge tone="indigo">{r.customRole?.name || r.role}</Badge> },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    {
      key: "actions",
      header: "Action",
      render: (r) =>
        r.role === "CRM_ORGANIZATION_ADMIN" ? (
          <span className="text-xs text-ink-muted">—</span>
        ) : (
          <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); setPermEmployee(r); }}>
            Permissions
          </Button>
        ),
    },
  ];

  const lookupCols: Column<LookupItem>[] = [
    { key: "category", header: "Category", render: (r) => <Badge tone="sky">{r.category}</Badge> },
    { key: "code", header: "Code", render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: "label", header: "Label", render: (r) => r.label },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.isActive === false ? "INACTIVE" : "ACTIVE"} /> },
    {
      key: "actions",
      header: "Action",
      render: (r) => (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={(e) => {
              e.stopPropagation();
              setEditLookup(r);
              setLkCode(r.code || "");
              setLkLabel(r.label || "");
              setLkSort(r.sortOrder != null ? String(r.sortOrder) : "");
            }}
          >
            Edit
          </Button>
          {r.isActive !== false && (
            <Button
              size="sm"
              variant="danger"
              onClick={async (e) => {
                e.stopPropagation();
                try {
                  await orgApi.deactivateLookup(r.id);
                  toast.success("Lookup deactivated");
                  loadAll();
                } catch (err) {
                  toast.error("Deactivate failed", err instanceof Error ? err.message : "Error");
                }
              }}
            >
              Deactivate
            </Button>
          )}
        </div>
      ),
    },
  ];

  // Roles stay with the Organization Admin, whatever permissions others hold.
  const tabs = [
    { id: "branches", label: "Branches", count: branches.length, permission: "branches:read" },
    { id: "colleges", label: "Colleges", count: colleges.length, permission: "colleges:read" },
    { id: "employees", label: "Employees", count: employees.length, permission: "users:manage" },
    { id: "roles", label: "Roles & Grants", count: roles.length, permission: "roles:manage" },
    { id: "lookups", label: "Lookups", count: lookups.length, permission: "lookups:read" },
  ].filter((item) => (item.id === "roles" ? isAdmin : hasAnyPermission(auth, [item.permission])));
  const tab = tabs.some((item) => item.id === selectedTab) ? selectedTab : tabs[0]?.id ?? "";

  return (
    <AppShell>
      <PageHeader
        title="Organization Hub"
        subtitle="Manage branches, colleges, team directory, custom roles & permission grants, and lookups."
      />

      <Tabs
        className="mb-5"
        active={tab}
        onChange={setTab}
        items={tabs}
      />

      {tab === "branches" && (
        <div className="space-y-3">
          {canManageBranches && (
            <div className="flex justify-end">
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setBranchOpen(true)}>Add Branch</Button>
            </div>
          )}
          <DataTable columns={withActions(branchCols, canManageBranches)} rows={branches} rowKey={(r) => r.id} />
        </div>
      )}

      {tab === "colleges" && (
        <div className="space-y-3">
          {canManageColleges && (
            <div className="flex justify-end">
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCollegeOpen(true)}>Add College</Button>
            </div>
          )}
          <DataTable columns={withActions(collegeCols, canManageColleges)} rows={colleges} rowKey={(r) => r.id} />
        </div>
      )}

      {tab === "employees" && (
        <div className="space-y-3">
          {can("users:manage") && (
            <div className="flex justify-end">
              <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setInviteOpen(true)}>Invite Employee</Button>
            </div>
          )}
          <DataTable columns={withActions(empCols, isAdmin)} rows={employees} rowKey={(r) => r.id} />
        </div>
      )}

      {tab === "roles" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="p-4 space-y-2">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase text-ink-secondary">Custom Roles</p>
              <Button size="sm" variant="soft" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => { setEditingRole(null); setRName(""); setRCode(""); setRDesc(""); setRoleOpen(true); }}>
                New
              </Button>
            </div>
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRole(r)}
                className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm transition-colors ${
                  selectedRole?.id === r.id
                    ? "border-brand bg-brand-soft/60 text-brand"
                    : "border-borderline bg-white hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">{r.name}</p>
                  <p className="truncate font-mono text-[11px] opacity-70">{r.code}</p>
                </div>
                <Shield className="h-4 w-4 shrink-0" />
              </button>
            ))}
          </Card>

          <Card className="lg:col-span-2 p-5">
            {selectedRole ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-ink">{selectedRole.name}</h3>
                    <p className="text-xs text-ink-secondary">{selectedRole.description || selectedRole.code}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditingRole(selectedRole);
                        setRName(selectedRole.name);
                        setRCode(selectedRole.code);
                        setRDesc(selectedRole.description || "");
                        setRoleOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="soft"
                      loading={saving}
                      onClick={async () => {
                        setSaving(true);
                        try {
                          await orgApi.updateRole(selectedRole.id, { active: selectedRole.active === false });
                          toast.success(selectedRole.active === false ? "Role activated" : "Role deactivated");
                          loadAll();
                        } catch (err) {
                          toast.error("Role update failed", err instanceof Error ? err.message : "Error");
                        } finally {
                          setSaving(false);
                        }
                      }}
                    >
                      {selectedRole.active === false ? "Activate" : "Deactivate"}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                      loading={saving}
                      onClick={async () => {
                        setSaving(true);
                        try {
                          await orgApi.deleteRole(selectedRole.id);
                          toast.success("Role deleted");
                          setSelectedRole(null);
                          loadAll();
                        } catch (err) {
                          toast.error("Delete failed", err instanceof Error ? err.message : "Error");
                        } finally {
                          setSaving(false);
                        }
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(availablePerms.length > 0 ? availablePerms : (selectedRole.grants || []).map((g) => g.permission)).map((perm) => (
                    <div key={perm} className="flex items-center justify-between gap-2 rounded-lg border border-borderline px-3 py-2 text-xs">
                      <span className="truncate font-mono text-ink">{perm}</span>
                      <select
                        value={grantsDraft[perm] || "NONE"}
                        onChange={(e) => setGrantsDraft((prev) => ({ ...prev, [perm]: e.target.value as Scope }))}
                        className="h-8 shrink-0 rounded-lg border border-borderline bg-white px-2 text-xs"
                        aria-label={`Scope for ${perm}`}
                      >
                        {SCOPES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <Button
                    size="sm"
                    loading={saving}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        await orgApi.updateRoleGrants(
                          selectedRole.id,
                          Object.entries(grantsDraft).map(([permission, scope]) => ({ permission, scope })),
                        );
                        toast.success("Grants saved");
                        loadAll();
                      } catch (err) {
                        toast.error("Grants save failed", err instanceof Error ? err.message : "Error");
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    Save Grants
                  </Button>
                  <div className="min-w-[220px] flex-1">
                    <Select
                      label="Assign to Employee"
                      placeholder="Select employee"
                      value={assignUserId}
                      onChange={(e) => setAssignUserId(e.target.value)}
                      options={employees.filter((e) => e.role !== "CRM_ORGANIZATION_ADMIN").map((e) => ({ value: e.id, label: e.name }))}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={saving}
                    onClick={async () => {
                      if (!assignUserId) {
                        toast.error("Select an employee");
                        return;
                      }
                      setSaving(true);
                      try {
                        await orgApi.assignRoleUser(selectedRole.id, assignUserId);
                        toast.success("Role assigned to employee");
                        setAssignUserId("");
                        loadAll();
                      } catch (err) {
                        toast.error("Assign failed", err instanceof Error ? err.message : "Error");
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    Assign User
                  </Button>
                </div>
              </div>
            ) : (
              <p className="py-12 text-center text-xs text-ink-muted">Select or create a custom role to inspect grants.</p>
            )}
          </Card>
        </div>
      )}

      {tab === "lookups" && (
        <div className="space-y-5">
          <div className="space-y-3">
            {canManageLookups && (
              <div className="flex justify-end">
                <Button icon={<Plus className="h-4 w-4" />} onClick={() => setLookupOpen(true)}>Add Lookup Value</Button>
              </div>
            )}
            <DataTable columns={withActions(lookupCols, canManageLookups)} rows={lookups} rowKey={(r) => r.id} />
          </div>

          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Lookup Field Bindings</h3>
            {canManageLookups && <div className="mb-4 flex flex-wrap items-end gap-2">
              <div className="min-w-[220px] flex-1">
                <Select label="Field" value={fbKey} onChange={(e) => setFbKey(e.target.value)} options={FIELD_KEYS.map((k) => ({ value: k, label: k }))} />
              </div>
              <div className="min-w-[180px] flex-1">
                <Input label="Category" value={fbCategory} onChange={(e) => setFbCategory(e.target.value)} placeholder="student_status" />
              </div>
              <Button
                size="sm"
                loading={saving}
                onClick={async () => {
                  if (!fbCategory.trim()) {
                    toast.error("Category is required");
                    return;
                  }
                  setSaving(true);
                  try {
                    await orgApi.upsertFieldBinding(fbKey, fbCategory.trim());
                    toast.success("Field binding saved");
                    setFbCategory("");
                    loadAll();
                  } catch (err) {
                    toast.error("Save failed", err instanceof Error ? err.message : "Error");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Save Binding
              </Button>
            </div>}
            <div className="divide-y divide-borderline">
              {bindings.length === 0 ? (
                <p className="py-4 text-center text-xs text-ink-muted">No field bindings configured.</p>
              ) : (
                bindings.map((b) => (
                  <div key={b.fieldKey} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <span className="font-mono text-ink">{b.fieldKey}</span>
                    <span className="flex items-center gap-2">
                      <Badge tone="sky">{b.category}</Badge>
                      {canManageLookups && <Button
                        size="sm"
                        variant="danger"
                        onClick={async () => {
                          setSaving(true);
                          try {
                            await orgApi.deleteFieldBinding(b.fieldKey);
                            toast.success("Binding removed");
                            loadAll();
                          } catch (err) {
                            toast.error("Remove failed", err instanceof Error ? err.message : "Error");
                          } finally {
                            setSaving(false);
                          }
                        }}
                      >
                        Remove
                      </Button>}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Add Branch Modal */}
      <Modal
        open={branchOpen}
        onClose={() => setBranchOpen(false)}
        title="Add Branch"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setBranchOpen(false)}>Cancel</Button>
            <Button
              loading={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await orgApi.createBranch({ branchName: bName, stateId: bState, city: bCity || undefined });
                  toast.success("Branch created");
                  setBranchOpen(false);
                  loadAll();
                } catch (err) {
                  toast.error("Failed", err instanceof Error ? err.message : "Error");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Create Branch
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Branch Name" required value={bName} onChange={(e) => setBName(e.target.value)} />
          <Select label="State" required placeholder="Select state" value={bState} onChange={(e) => setBState(e.target.value)} options={states.map((s) => ({ value: s.id, label: s.name }))} />
          <Input label="City" value={bCity} onChange={(e) => setBCity(e.target.value)} />
        </div>
      </Modal>

      {/* Add College Modal */}
      <Modal
        open={collegeOpen}
        onClose={() => setCollegeOpen(false)}
        title="Add College"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setCollegeOpen(false)}>Cancel</Button>
            <Button
              loading={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await orgApi.createCollege({ name: cName, city: cCity, country: cCountry });
                  toast.success("College created");
                  setCollegeOpen(false);
                  loadAll();
                } catch (err) {
                  toast.error("Failed", err instanceof Error ? err.message : "Error");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Create College
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="College Name" required value={cName} onChange={(e) => setCName(e.target.value)} />
          <Input label="City" required value={cCity} onChange={(e) => setCCity(e.target.value)} />
          <Input label="Country" required value={cCountry} onChange={(e) => setCCountry(e.target.value)} />
        </div>
      </Modal>

      {/* Invite Employee Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Employee"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setInviteOpen(false)}>Cancel</Button>
            <Button
              loading={saving}
              onClick={async () => {
                if (!invRole) {
                  toast.error("Select a role for this employee");
                  return;
                }
                setSaving(true);
                try {
                  if (invRole.startsWith("role:")) {
                    await authApi.inviteUser({ email: invEmail.trim(), role: invRole.slice(5) });
                  } else {
                    await authApi.inviteUser({ email: invEmail.trim(), customRoleId: invRole.slice(7) });
                  }
                  toast.success("Invitation sent");
                  setInviteOpen(false);
                  setInvEmail("");
                  setInvRole("");
                  loadAll();
                } catch (err) {
                  toast.error("Invite failed", err instanceof Error ? err.message : "Error");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Send Invite
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Employee Email" type="email" required value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
          <Select
            label="Role"
            required
            placeholder="Select role"
            value={invRole}
            onChange={(e) => setInvRole(e.target.value)}
            options={[
              ...(session?.workspaceType === "INTERNAL" ? ASSIGNABLE_INTERNAL : ASSIGNABLE_SAAS).map((r) => ({ value: `role:${r}`, label: r.replaceAll("_", " ") })),
              ...roles.map((r) => ({ value: `custom:${r.id}`, label: r.name })),
            ]}
          />
        </div>
      </Modal>

      {/* Create / Edit Role Modal */}
      <Modal
        open={roleOpen}
        onClose={() => setRoleOpen(false)}
        title={editingRole ? "Edit Custom Role" : "Create Custom Role"}
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setRoleOpen(false)}>Cancel</Button>
            <Button
              loading={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  if (editingRole) {
                    await orgApi.updateRole(editingRole.id, { name: rName, code: rCode, description: rDesc || null });
                    toast.success("Role updated");
                  } else {
                    await orgApi.createRole({ name: rName, code: rCode, description: rDesc || null });
                    toast.success("Role created");
                  }
                  setRoleOpen(false);
                  loadAll();
                } catch (err) {
                  toast.error("Failed", err instanceof Error ? err.message : "Error");
                } finally {
                  setSaving(false);
                }
              }}
            >
              {editingRole ? "Save Role" : "Create Role"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Role Name" required value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Admissions Officer" />
          <Input label="Role Code" required value={rCode} onChange={(e) => setRCode(e.target.value)} placeholder="ADMISSIONS_OFFICER" />
          <Input label="Description" value={rDesc} onChange={(e) => setRDesc(e.target.value)} />
        </div>
      </Modal>

      {/* Create Lookup Modal */}
      <Modal
        open={lookupOpen}
        onClose={() => setLookupOpen(false)}
        title="Add Lookup Value"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setLookupOpen(false)}>Cancel</Button>
            <Button
              loading={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await orgApi.createLookup({ category: lCat, code: lCode, label: lLabel });
                  toast.success("Lookup value added");
                  setLookupOpen(false);
                  loadAll();
                } catch (err) {
                  toast.error("Failed", err instanceof Error ? err.message : "Error");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Save Value
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Category" required value={lCat} onChange={(e) => setLCat(e.target.value)} placeholder="EXAM_TYPE" />
          <Input label="Code" required value={lCode} onChange={(e) => setLCode(e.target.value)} placeholder="IELTS" />
          <Input label="Label" required value={lLabel} onChange={(e) => setLLabel(e.target.value)} placeholder="IELTS Academic" />
        </div>
      </Modal>

      {/* Edit Lookup Modal */}
      <Modal
        open={Boolean(editLookup)}
        onClose={() => setEditLookup(null)}
        title="Edit Lookup Value"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={saving} onClick={() => setEditLookup(null)}>Cancel</Button>
            <Button
              loading={saving}
              onClick={async () => {
                if (!editLookup) return;
                setSaving(true);
                try {
                  await orgApi.updateLookup(editLookup.id, {
                    code: lkCode.trim(),
                    label: lkLabel.trim(),
                    ...(lkSort.trim() ? { sortOrder: Number(lkSort) } : {}),
                  });
                  toast.success("Lookup updated");
                  setEditLookup(null);
                  loadAll();
                } catch (err) {
                  toast.error("Failed", err instanceof Error ? err.message : "Error");
                } finally {
                  setSaving(false);
                }
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Code" required value={lkCode} onChange={(e) => setLkCode(e.target.value)} />
          <Input label="Label" required value={lkLabel} onChange={(e) => setLkLabel(e.target.value)} />
          <Input label="Sort Order (Optional)" type="number" value={lkSort} onChange={(e) => setLkSort(e.target.value)} />
        </div>
      </Modal>

      <BranchEditModal
        open={Boolean(editBranch)}
        branch={editBranch}
        states={states}
        employees={branchEmployees}
        onClose={() => setEditBranch(null)}
        onSaved={loadAll}
      />
      <BranchTeamModal
        open={Boolean(teamBranch)}
        branch={teamBranch}
        employees={branchEmployees}
        onClose={() => setTeamBranch(null)}
        onSaved={loadAll}
      />
      <BranchAreasModal
        open={Boolean(areasBranch)}
        branch={areasBranch}
        onClose={() => setAreasBranch(null)}
        onSaved={loadAll}
      />
      <CollegeEditModal
        open={Boolean(editCollege)}
        college={editCollege}
        onClose={() => setEditCollege(null)}
        onSaved={loadAll}
      />
      <CollegeEmployeesModal
        open={Boolean(collegeEmpFor)}
        college={collegeEmpFor}
        employees={employees}
        onClose={() => setCollegeEmpFor(null)}
        onSaved={loadAll}
      />
      <EmployeePermissionsModal
        open={Boolean(permEmployee)}
        employee={permEmployee}
        onClose={() => setPermEmployee(null)}
        onSaved={loadAll}
      />
    </AppShell>
  );
}

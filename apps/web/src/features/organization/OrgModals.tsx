"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/ToastProvider";
import { orgApi } from "@/lib/api";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { permissionLabel } from "@/lib/nav-access";
import type { BranchRecord, CollegeRecord, EmployeeRecord } from "@/lib/types";

type Option = { id: string; name: string };

function useBusy() {
  const [busy, setBusy] = useState(false);
  return { busy, setBusy };
}

export function BranchTeamModal({
  open,
  branch,
  employees,
  onClose,
  onSaved,
}: {
  open: boolean;
  branch: BranchRecord | null;
  employees: Option[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { busy, setBusy } = useBusy();
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (!open || !branch) return;
    orgApi
      .getBranchTeam(branch.id)
      .then((r) => {
        const ids = unwrapData<string[]>(r);
        setSelected(Array.isArray(ids) ? ids : []);
      })
      .catch((err) => {
        setSelected([]);
        toast.error("Could not load branch team", err instanceof Error ? err.message : "Error");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, branch?.id]);

  const save = async () => {
    if (!branch) return;
    setBusy(true);
    try {
      await orgApi.updateBranchTeam(branch.id, selected);
      toast.success("Branch team updated");
      onClose();
      onSaved();
    } catch (err) {
      toast.error("Team update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Branch Team"
      subtitle={branch?.branchName || ""}
      size="md"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={save}>Save Team</Button>
        </>
      }
    >
      <div className="space-y-2">
        {employees.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">No eligible branch employees found.</p>
        ) : (
          employees.map((emp) => (
            <label key={emp.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-borderline px-3 py-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={selected.includes(emp.id)}
                onChange={(e) =>
                  setSelected((prev) => (e.target.checked ? [...prev, emp.id] : prev.filter((x) => x !== emp.id)))
                }
                className="rounded border-slate-300 text-brand"
              />
              {emp.name}
            </label>
          ))
        )}
      </div>
    </Modal>
  );
}

interface AreaDraft {
  id?: string;
  name: string;
  aliases: string;
  pincodes: string;
}

export function BranchAreasModal({
  open,
  branch,
  onClose,
  onSaved,
}: {
  open: boolean;
  branch: BranchRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { busy, setBusy } = useBusy();
  const [areas, setAreas] = useState<AreaDraft[]>([]);

  useEffect(() => {
    if (!open || !branch) return;
    const drafts = (branch.areas || []).map((a) => ({
      id: a.id,
      name: a.name,
      aliases: (a.aliases?.length ? a.aliases : (a.values || []).filter((v) => v.kind === "ALIAS").map((v) => v.displayValue || v.normalizedValue || "")).join(", "),
      pincodes: (a.pincodes?.length ? a.pincodes : (a.values || []).filter((v) => v.kind === "PINCODE").map((v) => v.displayValue || v.normalizedValue || "")).join(", "),
    }));
    setAreas(drafts.length ? drafts : [{ name: "", aliases: "", pincodes: "" }]);
  }, [open, branch]);

  const update = (idx: number, patch: Partial<AreaDraft>) =>
    setAreas((prev) => prev.map((a, i) => (i === idx ? { ...a, ...patch } : a)));

  const save = async () => {
    if (!branch) return;
    const payload = areas
      .filter((a) => a.name.trim())
      .map((a) => ({
        ...(a.id ? { id: a.id } : {}),
        name: a.name.trim(),
        aliases: a.aliases.split(",").map((s) => s.trim()).filter(Boolean),
        pincodes: a.pincodes.split(",").map((s) => s.trim()).filter(Boolean),
      }));
    setBusy(true);
    try {
      await orgApi.updateBranchAreas(branch.id, payload as Array<Record<string, unknown>>);
      toast.success("Branch areas updated");
      onClose();
      onSaved();
    } catch (err) {
      toast.error("Areas update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Branch Areas"
      subtitle="Comma-separate aliases and pincodes. Blank area rows are ignored."
      size="lg"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={save}>Save Areas</Button>
        </>
      }
    >
      <div className="space-y-3">
        {areas.map((area, idx) => (
          <div key={idx} className="space-y-2 rounded-xl border border-borderline p-3">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Input label="Area Name" required value={area.name} onChange={(e) => update(idx, { name: e.target.value })} />
              </div>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setAreas((prev) => prev.filter((_, i) => i !== idx))}
              >
                Remove
              </Button>
            </div>
            <Textarea label="Aliases (comma separated)" className="min-h-[56px]" value={area.aliases} onChange={(e) => update(idx, { aliases: e.target.value })} />
            <Textarea label="Pincodes (comma separated)" className="min-h-[56px]" value={area.pincodes} onChange={(e) => update(idx, { pincodes: e.target.value })} />
          </div>
        ))}
        <Button variant="soft" size="sm" onClick={() => setAreas((prev) => [...prev, { name: "", aliases: "", pincodes: "" }])}>
          Add Area
        </Button>
      </div>
    </Modal>
  );
}

export function CollegeEditModal({
  open,
  college,
  onClose,
  onSaved,
}: {
  open: boolean;
  college: CollegeRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { busy, setBusy } = useBusy();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");

  useEffect(() => {
    if (!open || !college) return;
    setName(college.name || "");
    setCode(college.code || "");
    setCity(college.city || "");
    setCountry(college.country || "");
  }, [open, college]);

  const save = async () => {
    if (!college) return;
    setBusy(true);
    try {
      await orgApi.updateCollege(college.id, {
        name: name.trim(),
        code: code.trim() || null,
        city: city.trim(),
        country: country.trim(),
      });
      toast.success("College updated");
      onClose();
      onSaved();
    } catch (err) {
      toast.error("College update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async () => {
    if (!college) return;
    setBusy(true);
    try {
      await orgApi.deactivateCollege(college.id);
      toast.success("College deactivated");
      onClose();
      onSaved();
    } catch (err) {
      toast.error("Deactivate failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Edit College"
      size="sm"
      footer={
        <>
          {college?.isActive !== false && (
            <Button variant="danger" disabled={busy} onClick={deactivate}>Deactivate</Button>
          )}
          <span className="flex-1" />
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={save}>Save College</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input label="College Name" required value={name} onChange={(e) => setName(e.target.value)} />
        <Input label="Code (Optional)" value={code} onChange={(e) => setCode(e.target.value)} />
        <Input label="City" required value={city} onChange={(e) => setCity(e.target.value)} />
        <Input label="Country" required value={country} onChange={(e) => setCountry(e.target.value)} />
      </div>
    </Modal>
  );
}

export function CollegeEmployeesModal({
  open,
  college,
  employees,
  onClose,
  onSaved,
}: {
  open: boolean;
  college: CollegeRecord | null;
  employees: EmployeeRecord[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { busy, setBusy } = useBusy();
  const [granted, setGranted] = useState<Array<{ employeeId: string; name: string }>>([]);
  const [pick, setPick] = useState("");

  const loadGranted = async (collegeId: string) => {
    try {
      const res = await orgApi.collegeEmployees(collegeId);
      const rows = unwrapList<{ employeeId: string; employee?: { id: string; name: string } }>(res).items;
      setGranted(rows.map((r) => ({ employeeId: r.employeeId || r.employee?.id || "", name: r.employee?.name || r.employeeId })));
    } catch (err) {
      toast.error("Could not load college employees", err instanceof Error ? err.message : "Error");
    }
  };

  useEffect(() => {
    if (open && college) loadGranted(college.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, college?.id]);

  const grant = async () => {
    if (!college || !pick) return;
    setBusy(true);
    try {
      await orgApi.grantCollegeEmployee(college.id, pick);
      toast.success("Employee access granted");
      setPick("");
      await loadGranted(college.id);
      onSaved();
    } catch (err) {
      toast.error("Grant failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (employeeId: string) => {
    if (!college) return;
    setBusy(true);
    try {
      await orgApi.revokeCollegeEmployee(college.id, employeeId);
      toast.success("Employee access revoked");
      await loadGranted(college.id);
      onSaved();
    } catch (err) {
      toast.error("Revoke failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const admissionEmployees = employees.filter((e) => e.role === "ADMISSION");

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="College Employee Access"
      subtitle={college?.name || ""}
      size="md"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
          <Button loading={busy} onClick={grant}>Grant Access</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Select
          label="Admission Employee"
          placeholder="Select employee"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          options={admissionEmployees.map((e) => ({ value: e.id, label: e.name }))}
        />
        <div className="divide-y divide-borderline rounded-xl border border-borderline">
          {granted.length === 0 ? (
            <p className="p-4 text-center text-xs text-ink-muted">No employee access granted yet.</p>
          ) : (
            granted.map((g) => (
              <div key={g.employeeId} className="flex items-center justify-between p-3 text-xs">
                <span className="font-medium text-ink">{g.name}</span>
                <Button size="sm" variant="danger" disabled={busy} onClick={() => revoke(g.employeeId)}>
                  Revoke
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}

const PERMISSION_SEARCH_DELAY_MS = 250;
/** "Students read" and "students:read" are the same search. */
const searchWords = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function EmployeePermissionsModal({
  open,
  employee,
  onClose,
  onSaved,
}: {
  open: boolean;
  employee: EmployeeRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { busy, setBusy } = useBusy();
  const [permissions, setPermissions] = useState<Array<{ permission: string; scope: string; effective: boolean }>>([]);
  const [enabled, setEnabled] = useState<string[]>([]);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");

  // The list is filtered only after typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText), PERMISSION_SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  // Search only hides rows; ticks on hidden rows are kept and saved.
  const shownPermissions = useMemo(() => {
    const words = searchWords(search);
    return permissions.filter(({ permission }) => {
      const text = `${permission} ${permissionLabel(permission)}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [permissions, search]);

  useEffect(() => {
    if (!open || !employee) return;
    setSearchText("");
    setSearch("");
    orgApi
      .employeePermissions(employee.id)
      .then((r) => {
        const d = unwrapData<{ permissions?: Array<{ permission: string; scope: string; effective: boolean }> }>(r);
        const list = d?.permissions || [];
        setPermissions(list);
        setEnabled(list.filter((p) => p.effective).map((p) => p.permission));
      })
      .catch((err) => {
        toast.error("Could not load permissions", err instanceof Error ? err.message : "Error");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, employee?.id]);

  const save = async (payload: { enabled: string[]; reset?: boolean }) => {
    if (!employee) return;
    setBusy(true);
    try {
      await orgApi.updateEmployeePermissions(employee.id, payload);
      toast.success("Permissions updated");
      onClose();
      onSaved();
    } catch (err) {
      toast.error("Permissions update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Employee Permissions"
      subtitle={employee ? `${employee.name} (${employee.customRole?.name || employee.role})` : ""}
      size="lg"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => save({ enabled: [], reset: true })}>Reset to Role Defaults</Button>
          <span className="flex-1" />
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} onClick={() => save({ enabled })}>Save Permissions</Button>
        </>
      }
    >
      <div className="sticky -top-4 z-10 -mx-5 -mt-4 mb-3 bg-white px-5 pb-2 pt-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="search"
            aria-label="Search permissions"
            placeholder="Search permissions, e.g. students"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none"
          />
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {shownPermissions.map((p) => (
          <label key={p.permission} className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-borderline px-3 py-2 text-xs">
            <span className="flex items-center gap-2 font-mono text-ink">
              <input
                type="checkbox"
                checked={enabled.includes(p.permission)}
                onChange={(e) =>
                  setEnabled((prev) => (e.target.checked ? [...prev, p.permission] : prev.filter((x) => x !== p.permission)))
                }
                className="rounded border-slate-300 text-brand"
              />
              {permissionLabel(p.permission)}
            </span>
            <Badge tone="slate">{p.scope}</Badge>
          </label>
        ))}
        {permissions.length === 0 && (
          <p className="col-span-full py-6 text-center text-xs text-ink-muted">No permissions available for this employee.</p>
        )}
        {permissions.length > 0 && shownPermissions.length === 0 && (
          <p className="col-span-full py-6 text-center text-xs text-ink-muted">No permission matches your search. Try another word.</p>
        )}
      </div>
    </Modal>
  );
}

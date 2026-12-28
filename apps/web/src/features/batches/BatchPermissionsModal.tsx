"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi, orgApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { humanizeEnum } from "@/lib/cn";
import { BATCH_PERMISSION_LABELS } from "@/lib/nav-access";
import { HistoryList } from "./HistoryList";
import { errorText, type BatchReference } from "./types";

const VIEW = "batches:read";
const BATCH_PERMISSIONS = Object.keys(BATCH_PERMISSION_LABELS);

interface EmployeePermission { permission: string; scope: string; effective: boolean }
interface PermissionHistoryEntry {
  id: string;
  createdAt: string;
  actor: string | null;
  employee: string | null;
  changes: Array<{ permission: string; from: string | null; to: string | null }>;
}

const readPermissions = async (employeeId: string) =>
  unwrapData<{ permissions?: EmployeePermission[] }>(await orgApi.employeePermissions(employeeId)).permissions ?? [];

/** Organization Admin only. The API checks this too. Every other permission of the employee stays as it is. */
export function BatchPermissionsModal({ reference, onClose }: { reference: BatchReference; onClose: () => void }) {
  const toast = useToast();
  const [tab, setTab] = useState("access");
  const [employeeId, setEmployeeId] = useState("");
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [limited, setLimited] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!employeeId) return;
    let current = true;
    setChosen(null);
    readPermissions(employeeId)
      .then((permissions) => {
        if (!current) return;
        const batch = permissions.filter(({ permission, effective }) => effective && BATCH_PERMISSIONS.includes(permission));
        setChosen(batch.filter(({ scope }) => scope === "ALL").map(({ permission }) => permission));
        setLimited(batch.some(({ scope }) => scope !== "ALL"));
      })
      .catch((error) => {
        if (!current) return;
        setEmployeeId("");
        toast.error("Could not load the permissions", errorText(error));
      });
    return () => { current = false; };
  }, [employeeId, toast]);

  /** Every action needs View, so they are ticked and cleared together. */
  const toggle = (permission: string) =>
    setChosen((current) => {
      if (!current) return current;
      if (current.includes(permission)) return permission === VIEW ? [] : current.filter((item) => item !== permission);
      return [...new Set([VIEW, ...current, permission])];
    });

  const save = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      // The API saves all permissions together, so the others are read again just before saving.
      const others = (await readPermissions(employeeId)).filter(({ permission, effective }) => effective && !BATCH_PERMISSIONS.includes(permission));
      await orgApi.updateEmployeePermissions(employeeId, { enabled: [...others.map(({ permission }) => permission), ...chosen] });
      toast.success("Batch permissions saved", "The employee sees the change after refreshing the page.");
      setEmployeeId("");
      setChosen(null);
    } catch (error) {
      toast.error("Permissions were not saved", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const employees = reference.employees
    .filter(({ role }) => role !== "CRM_ORGANIZATION_ADMIN")
    .map(({ id, name, role }) => ({ value: id, label: name, hint: humanizeEnum(role) }));

  return (
    <Modal
      open
      size="lg"
      title="Batch Permissions"
      subtitle="Nobody can use the Batch module until you allow it here. Organization Admins always have full access."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
          {tab === "access" && <Button loading={busy} disabled={!employeeId || !chosen} onClick={save}>Save Permissions</Button>}
        </>
      }
    >
      <Tabs items={[{ id: "access", label: "Access" }, { id: "history", label: "History" }]} active={tab} onChange={setTab} />
      {tab === "history" ? (
        <div className="mt-3">
          <HistoryList<PermissionHistoryEntry>
            fetchPage={batchesApi.permissionHistory}
            describe={({ employee, changes }) => (
              <>
                Permissions of <b>{employee ?? "a former employee"}</b> changed
                <ul className="mt-1 text-xs text-ink-secondary">
                  {changes.map(({ permission, to }) => (
                    <li key={permission}>{BATCH_PERMISSION_LABELS[permission] ?? permission}: {to === "ALLOW" ? "allowed" : to === "DENY" ? "blocked" : "removed"}</li>
                  ))}
                </ul>
              </>
            )}
          />
        </div>
      ) : (
        <div className="mt-4 min-h-[280px] space-y-4">
          <MultiSelect single required label="Employee" placeholder="Select employee…" options={employees} values={employeeId ? [employeeId] : []} onChange={([id]) => setEmployeeId(id ?? "")} />
          {employeeId && !chosen && <p className="flex items-center gap-2 text-sm text-ink-secondary"><Loader2 className="h-4 w-4 animate-spin text-brand" /> Loading permissions…</p>}
          {employeeId && chosen && (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {BATCH_PERMISSIONS.map((permission) => (
                  <label key={permission} className="flex cursor-pointer items-center gap-2 rounded-lg border border-borderline px-3 py-2 text-sm text-ink">
                    <input type="checkbox" checked={chosen.includes(permission)} onChange={() => toggle(permission)} className="rounded border-slate-300 text-brand" />
                    {BATCH_PERMISSION_LABELS[permission]}
                  </label>
                ))}
              </div>
              <p className="text-xs text-ink-muted">Every action also needs View. View shows all batches with the students in them, including their invitation, visa and ticket files.</p>
              {limited && <p className="text-xs text-amber-700">This employee&apos;s role gives a batch permission for part of the organization only, which the Batch module does not accept. Change that role to the whole organization or to none.</p>}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

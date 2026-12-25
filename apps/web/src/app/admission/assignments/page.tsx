"use client";

import { useEffect, useState } from "react";
import {
  isForbiddenWorkspaceError,
  workspaceApi,
  type CollegeEmployeeAccess,
  type Employee,
  type ManagedCollege,
} from "../../../lib/crm-workspace";
import { Button, safeUserMessage, useConfirm, useToast } from "../../../components/ui";

type Row = {
  id: string;
  preference: number;
  assignedToId: string | null;
  status: string;
  college: { id: string; name: string };
  student: { fullName: string; registrationId: string };
};
type AssignmentHistory = {
  id: string;
  createdAt: string;
  previousAssignee: { name: string } | null;
  newAssignee: { name: string } | null;
  changedBy: { name: string } | null;
};
type CollegeAccessHistory = {
  id: string;
  employee: { name: string; email: string };
  action: string;
  createdAt: string;
  changedBy: { name: string } | null;
};

export default function AdmissionAssignmentsPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [colleges, setColleges] = useState<ManagedCollege[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [accessByCollege, setAccessByCollege] = useState<
    Record<string, CollegeEmployeeAccess[]>
  >({});
  const [employeeId, setEmployeeId] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [accessHistory, setAccessHistory] = useState<CollegeAccessHistory[]>(
    [],
  );
  const [historyFor, setHistoryFor] = useState("");
  const [assignmentHistory, setAssignmentHistory] = useState<
    AssignmentHistory[]
  >([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [employeeResult, collegeResult, overviewResult] = await Promise.all(
        [
          workspaceApi.admissionEmployees(),
          workspaceApi.colleges(),
          workspaceApi.admissionOverview(),
        ],
      );
      const applications = (overviewResult.data as { applications: Row[] })
        .applications;
      const collegeIds = [
        ...new Set(applications.map((row) => row.college.id)),
      ];
      const accessResults = await Promise.all(
        collegeIds.map(async (id) => {
          const result = await workspaceApi.collegeEmployees(id);
          return [id, result.data ?? []] as const;
        }),
      );
      setEmployees(employeeResult.data ?? []);
      setColleges(collegeResult.data ?? []);
      setRows(applications);
      setAccessByCollege(Object.fromEntries(accessResults));
    } catch (err) {
      if (!isForbiddenWorkspaceError(err))
        setError(
          err instanceof Error ? err.message : "Could not load assignment data.",
        );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const grantCollegeAccess = async () => {
    if (!employeeId || !collegeId || saving) return;
    setSaving(true);
    setError("");
    try {
      await workspaceApi.assignCollegeEmployee(collegeId, employeeId);
      setNotice("College access granted.");
      toast({ title: "College access granted.", tone: "success" });
      await load();
    } catch (err) {
      const message = safeUserMessage(err instanceof Error ? err.message : undefined, "Could not grant college access."); setError(message); toast({ title: message, tone: "error" });
    } finally { setSaving(false); }
  };

  const assignApplication = async (row: Row, assigneeId: string) => {
    if (saving) return;
    if (!assigneeId && !(await confirm({ title: "Unassign application", description: `Remove the current assignee from ${row.student.fullName}'s application?` }))) return;
    setSaving(true);
    setError("");
    try {
      if (assigneeId)
        await workspaceApi.assignAdmissionApplication(row.id, assigneeId);
      else await workspaceApi.unassignAdmissionApplication(row.id);
      setNotice("Application assignment updated.");
      toast({ title: "Application assignment updated.", tone: "success" });
      await load();
    } catch (err) {
      const message = safeUserMessage(err instanceof Error ? err.message : undefined, "Could not assign application."); setError(message); toast({ title: message, tone: "error" });
    } finally { setSaving(false); }
  };

  const showAccessHistory = async () => {
    if (!collegeId) return;
    setError("");
    try {
      const result =
        await workspaceApi.admissionCollegeAccessHistory(collegeId);
      setAccessHistory((result.data ?? []) as CollegeAccessHistory[]);
      setHistoryFor("college");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load college access history.",
      );
    }
  };

  const showAssignmentHistory = async (applicationId: string) => {
    setError("");
    try {
      const result =
        await workspaceApi.admissionAssignmentHistory(applicationId);
      setAssignmentHistory((result.data ?? []) as AssignmentHistory[]);
      setHistoryFor(applicationId);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load assignment history.",
      );
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-teal-800">ORG ADMINISTRATION</p>
      <h1 className="mt-1 text-3xl font-bold">Admission assignments</h1>
      <p className="mt-2 text-slate-600">
        Grant college access, then assign or reassign eligible applications.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-5 rounded-xl bg-emerald-50 p-4 text-emerald-800"
        >
          {notice}
        </p>
      )}

      <section className="mt-6 rounded-2xl border bg-white p-5">
        <h2 className="font-semibold">Grant college access</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto_auto]">
          <select
            aria-label="Admission employee"
            className="min-h-11 rounded-lg border px-3"
            value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}
          >
            <option value="">Select Admission employee</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.name} · {employee.email}
              </option>
            ))}
          </select>
          <select
            aria-label="College"
            className="min-h-11 rounded-lg border px-3"
            value={collegeId}
            onChange={(event) => {
              setCollegeId(event.target.value);
              setHistoryFor("");
            }}
          >
            <option value="">Select college</option>
            {colleges
              .filter((college) => college.isActive)
              .map((college) => (
                <option key={college.id} value={college.id}>
                  {college.name}
                </option>
              ))}
          </select>
          <Button
            type="button"
            onClick={() => void grantCollegeAccess()}
            disabled={!employeeId || !collegeId || saving}
            loading={saving}
          >
            Grant access
          </Button>
          <button
            onClick={() => void showAccessHistory()}
            disabled={!collegeId}
            className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            Access history
          </button>
        </div>
        {historyFor === "college" && (
          <HistoryList
            rows={accessHistory.map((entry) => ({
              id: entry.id,
              text: `${entry.employee.name} (${entry.employee.email}) · ${entry.action.replaceAll("_", " ")} · ${new Date(entry.createdAt).toLocaleString()} · by ${entry.changedBy?.name ?? "System"}`,
            }))}
            empty="No access history is available."
          />
        )}
      </section>

      <section className="mt-6 rounded-2xl border bg-white p-5">
        <h2 className="font-semibold">Assign applications</h2>
        {loading ? (
          <p role="status" className="mt-4 text-sm text-slate-500">
            Loading assignments…
          </p>
        ) : rows.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">
            No eligible applications to assign.
          </p>
        ) : (
          <div className="mt-4 divide-y">
            {rows.map((row) => {
              const activeAdmissionIds = new Set(
                employees.map((employee) => employee.id),
              );
              const assignedEmployees = (
                accessByCollege[row.college.id] ?? []
              ).filter(({ employee }) => activeAdmissionIds.has(employee.id));
              return (
                <div key={row.id} className="py-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="min-w-56 flex-1">
                      <p className="font-medium">
                        {row.student.fullName} · {row.student.registrationId}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {row.college.name} · Preference {row.preference} ·{" "}
                        {row.status.replaceAll("_", " ")}
                      </p>
                    </div>
                    <select
                      aria-label={`Assign ${row.student.fullName}`}
                      disabled={saving}
                      className="min-h-10 min-w-64 rounded-lg border px-3 text-sm"
                      value={row.assignedToId ?? ""}
                      onChange={(event) =>
                        void assignApplication(row, event.target.value)
                      }
                    >
                      <option value="">Unassigned</option>
                      {row.assignedToId &&
                        !assignedEmployees.some(
                          ({ employee }) => employee.id === row.assignedToId,
                        ) && (
                          <option value={row.assignedToId} disabled>
                            Current assignee has no college access
                          </option>
                        )}
                      {assignedEmployees.map(({ employee }) => (
                        <option key={employee.id} value={employee.id}>
                          {employee.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => void showAssignmentHistory(row.id)}
                      className="rounded-lg border px-3 py-2 text-sm font-semibold"
                    >
                      Assignment history
                    </button>
                  </div>
                  {historyFor === row.id && (
                    <HistoryList
                      rows={assignmentHistory.map((entry) => ({
                        id: entry.id,
                        text: `${entry.previousAssignee?.name ?? "Unassigned"} → ${entry.newAssignee?.name ?? "Unassigned"} · ${new Date(entry.createdAt).toLocaleString()} · by ${entry.changedBy?.name ?? "System"}`,
                      }))}
                      empty="No assignment history is available."
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function HistoryList({
  rows,
  empty,
}: {
  rows: Array<{ id: string; text: string }>;
  empty: string;
}) {
  return rows.length === 0 ? (
    <p className="mt-4 text-sm text-slate-500">{empty}</p>
  ) : (
    <ul className="mt-4 space-y-2">
      {rows.map((row) => (
        <li
          key={row.id}
          className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700"
        >
          {row.text}
        </li>
      ))}
    </ul>
  );
}

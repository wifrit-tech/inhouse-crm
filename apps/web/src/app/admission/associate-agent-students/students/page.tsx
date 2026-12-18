"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  workspaceApi,
  type AgentStudentRow,
} from "../../../../lib/crm-workspace";

export default function AgentStudentsPage() {
  const [students, setStudents] = useState<AgentStudentRow[]>([]);
  const [search, setSearch] = useState("");
  const [agentId, setAgentId] = useState("");
  const [agents, setAgents] = useState<Array<{ id: string; name: string }>>([]);
  const [assignees, setAssignees] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [statuses, setStatuses] = useState<
    Array<{ id: string; label: string }>
  >([]);
  const [user, setUser] = useState<{ id: string; role: string } | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [reassigningId, setReassigningId] = useState<string | null>(null);
  const [assigneeDrafts, setAssigneeDrafts] = useState<Record<string, string>>(
    {},
  );
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, string>>({});
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      workspaceApi.agentReferenceData(),
      workspaceApi.currentUser(),
    ])
      .then(([reference, profile]) => {
        if (!active) return;
        setAgents(reference.data?.agents ?? []);
        setUser({ id: profile.data.id, role: profile.data.role });
        const manage =
          profile.data.role === "ADMISSION" &&
          profile.data.permissions["agents:manage"] !== undefined &&
          profile.data.permissions["agents:manage"] !== "NONE";
        setCanManage(manage);
        if (manage)
          void workspaceApi
            .agentStudentAssignees()
            .then((result) => {
              if (active) setAssignees(result.data ?? []);
            })
            .catch((reason) => {
              if (active)
                setError(
                  reason instanceof Error
                    ? reason.message
                    : "Could not load Admission assignees.",
                );
            });
      })
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load Agent list access.",
          );
      });
    void workspaceApi
      .fieldBindings()
      .then(async (result) => {
        const category = result.data?.find(
          (binding) => binding.fieldKey === "student.status",
        )?.category;
        if (!category) return;
        const values = await workspaceApi.lookupValues(
          `category=${encodeURIComponent(category)}`,
        );
        if (active)
          setStatuses(
            (values.data ?? []).map(({ id, label }) => ({ id, label })),
          );
      })
      .catch(() => {
        if (active) setStatuses([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void workspaceApi
      .agentStudents({
        page,
        pageSize: 20,
        ...(agentId ? { agentId } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      })
      .then((result) => {
        if (!active) return;
        setStudents(result.data ?? []);
        setTotal(result.meta?.total ?? 0);
      })
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load Agent Students.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [agentId, page, search]);

  const field = "mt-1 min-h-11 w-full rounded-lg border bg-white px-3 text-sm";
  const reassign = async (studentId: string) => {
    const assigneeId = assigneeDrafts[studentId];
    if (!assigneeId) return;
    setSavingId(studentId);
    try {
      await workspaceApi.reassignAgentStudent(
        studentId,
        assigneeId,
        reasonDrafts[studentId]?.trim() || undefined,
      );
      setReassigningId(null);
      const result = await workspaceApi.agentStudents({
        page,
        pageSize: 20,
        ...(agentId ? { agentId } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      setStudents(result.data ?? []);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not reassign Agent Student.",
      );
    } finally {
      setSavingId(null);
    }
  };
  const saveStatus = async (student: AgentStudentRow) => {
    const statusId = statusDrafts[student.id] ?? student.status?.id;
    if (!statusId) return;
    setSavingId(student.id);
    try {
      await workspaceApi.updateAgentStudentStatus(
        student.id,
        statusId,
        remarkDrafts[student.id] ?? student.agentAdmissionRemarks,
      );
      const result = await workspaceApi.agentStudents({
        page,
        pageSize: 20,
        ...(agentId ? { agentId } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      setStudents(result.data ?? []);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not update admission status.",
      );
    } finally {
      setSavingId(null);
    }
  };
  return (
    <main className="mx-auto max-w-7xl">
      <Link
        href="/admission/associate-agent-students"
        className="text-sm text-teal-800 underline"
      >
        ← Agent List
      </Link>
      <p className="mt-5 text-sm font-semibold text-teal-800">
        ADMISSION DEPARTMENT
      </p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Agent Students</h1>
          <p className="mt-1 text-slate-600">
            Students registered through an Agent.
          </p>
        </div>
        {canManage && (
          <Link
            href="/admission/associate-agent-students/students/new"
            className="rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white"
          >
            Add Agent Student
          </Link>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      <div className="mt-5 grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-2">
        <label className="text-sm">
          Search
          <input
            className={field}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Name, mobile, or registration ID"
          />
        </label>
        <label className="text-sm">
          Agent
          <select
            className={field}
            value={agentId}
            onChange={(event) => {
              setAgentId(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All Agents</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-5 overflow-x-auto rounded-xl border bg-white">
        {loading ? (
          <p className="p-6 text-sm text-slate-500" role="status">
            Loading Agent Students…
          </p>
        ) : students.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No Agent Students found.</p>
        ) : (
          <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                {[
                  "Registration ID",
                  "Student",
                  "Mobile",
                  "Agent",
                  "Branch",
                  "State",
                  "Assigned Employee",
                  "Admission Status",
                  "Registration Payment",
                  ...(canManage ? ["Assignment"] : []),
                ].map((heading) => (
                  <th key={heading} className="px-4 py-3">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {students.map((student) => {
                const assignee = student.agentAdmissionAssignee;
                const inactiveAssignee =
                  !assignee ||
                  assignee.role !== "ADMISSION" ||
                  assignee.status !== "ACTIVE";
                const canUpdate =
                  canManage ||
                  (user?.role === "ADMISSION" &&
                    student.agentAdmissionAssigneeId === user.id);
                return (
                  <tr key={student.id} className="border-t align-top">
                    <td className="px-4 py-3 font-medium">
                      {student.registrationId}
                    </td>
                    <td className="px-4 py-3">{student.fullName}</td>
                    <td className="px-4 py-3">{student.phone}</td>
                    <td className="px-4 py-3">{student.agent?.name ?? "—"}</td>
                    <td className="px-4 py-3">{student.branch.branchName}</td>
                    <td className="px-4 py-3">{student.state.name}</td>
                    <td className="px-4 py-3">
                      {assignee?.name ?? "Unassigned"}
                      {inactiveAssignee && (
                        <span className="ml-2 inline-block rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900">
                          {assignee ? "Inactive assignee" : "Unassigned"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {canUpdate && statuses.length ? (
                        <div className="min-w-48 space-y-2">
                          <select
                            className={field}
                            value={
                              statusDrafts[student.id] ??
                              student.status?.id ??
                              ""
                            }
                            onChange={(event) =>
                              setStatusDrafts((current) => ({
                                ...current,
                                [student.id]: event.target.value,
                              }))
                            }
                          >
                            <option value="">Select status</option>
                            {statuses.map((status) => (
                              <option key={status.id} value={status.id}>
                                {status.label}
                              </option>
                            ))}
                          </select>
                          <textarea
                            className="w-full rounded-lg border p-2 text-sm"
                            maxLength={2000}
                            aria-label="Admission remarks"
                            placeholder="Remarks"
                            value={
                              remarkDrafts[student.id] ??
                              student.agentAdmissionRemarks ??
                              ""
                            }
                            onChange={(event) =>
                              setRemarkDrafts((current) => ({
                                ...current,
                                [student.id]: event.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            disabled={
                              savingId === student.id ||
                              !(statusDrafts[student.id] ?? student.status?.id)
                            }
                            onClick={() => void saveStatus(student)}
                            className="rounded-lg border px-3 py-1.5 text-xs"
                          >
                            Save status
                          </button>
                        </div>
                      ) : (
                        (student.status?.label ?? "—")
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {student.payments.find(
                        (payment) => payment.stage === "REGISTRATION",
                      )?.status ?? "Pending"}
                    </td>
                    {canManage && (
                      <td className="px-4 py-3">
                        {reassigningId === student.id ? (
                          <div className="min-w-52 space-y-2">
                            <select
                              className={field}
                              value={assigneeDrafts[student.id] ?? ""}
                              onChange={(event) =>
                                setAssigneeDrafts((current) => ({
                                  ...current,
                                  [student.id]: event.target.value,
                                }))
                              }
                            >
                              <option value="">Select employee</option>
                              {assignees.map((employee) => (
                                <option key={employee.id} value={employee.id}>
                                  {employee.name}
                                </option>
                              ))}
                            </select>
                            <input
                              className={field}
                              maxLength={1000}
                              placeholder="Reason (optional)"
                              value={reasonDrafts[student.id] ?? ""}
                              onChange={(event) =>
                                setReasonDrafts((current) => ({
                                  ...current,
                                  [student.id]: event.target.value,
                                }))
                              }
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={
                                  savingId === student.id ||
                                  !assigneeDrafts[student.id]
                                }
                                onClick={() => void reassign(student.id)}
                                className="rounded-lg bg-teal-800 px-3 py-1.5 text-xs text-white"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setReassigningId(null)}
                                className="rounded-lg border px-3 py-1.5 text-xs"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setReassigningId(student.id);
                              setAssigneeDrafts((current) => ({
                                ...current,
                                [student.id]:
                                  student.agentAdmissionAssigneeId ?? "",
                              }));
                            }}
                            className="rounded-lg border px-3 py-1.5 text-xs"
                          >
                            Reassign
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
        <span>
          {total} student{total === 1 ? "" : "s"}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((value) => value - 1)}
            className="rounded-lg border px-3 py-2 disabled:opacity-50"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page * 20 >= total || loading}
            onClick={() => setPage((value) => value + 1)}
            className="rounded-lg border px-3 py-2 disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>
    </main>
  );
}

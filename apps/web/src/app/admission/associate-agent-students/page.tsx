"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  WorkspaceError,
  workspaceApi,
  type AgentInput,
  type AgentRow,
} from "../../../lib/crm-workspace";
import { Button, Input, safeUserMessage, Select, useConfirm, useToast } from "../../../components/ui";

type Country = { id: string; name: string; isActive: boolean };
const emptyForm: AgentInput = {
  name: "",
  company: "",
  handledBy: "",
  countryId: null,
  collegeId: null,
};

export default function AdmissionAgentsPage() {
  const confirm = useConfirm();
  const toast = useToast();
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [countries, setCountries] = useState<Country[]>([]);
  const [colleges, setColleges] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [canManageAgents, setCanManageAgents] = useState(false);
  const [canManageStudents, setCanManageStudents] = useState(false);
  const [canReadStudents, setCanReadStudents] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [form, setForm] = useState<AgentInput>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listLoadFailed, setListLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setListLoadFailed(false);
    try {
      const result = await workspaceApi.agents({ search, page, pageSize: 20 });
      setAgents(result.data ?? []);
      setTotalPages(result.meta?.totalPages ?? 1);
    } catch (reason) {
      setListLoadFailed(
        reason instanceof WorkspaceError && reason.status >= 500,
      );
      setError(
        reason instanceof WorkspaceError && reason.status >= 500
          ? "The Agent List could not be loaded because the server returned an error. Check the API server log for details, then retry."
          : reason instanceof Error
            ? reason.message
            : "Could not load Agents.",
      );
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    let active = true;
    const fetchAgents = async () => {
      setLoading(true);
      setError("");
      setListLoadFailed(false);
      try {
        const result = await workspaceApi.agents({
          search,
          page,
          pageSize: 20,
        });
        if (active) {
          setAgents(result.data ?? []);
          setTotalPages(result.meta?.totalPages ?? 1);
        }
      } catch (reason) {
        if (active) {
          setListLoadFailed(
            reason instanceof WorkspaceError && reason.status >= 500,
          );
          setError(
            reason instanceof WorkspaceError && reason.status >= 500
              ? "The Agent List could not be loaded because the server returned an error. Check the API server log for details, then retry."
              : reason instanceof Error
                ? reason.message
                : "Could not load Agents.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void fetchAgents();
    return () => {
      active = false;
    };
  }, [search, page]);

  useEffect(() => {
    void Promise.all([
      workspaceApi.currentUser(),
      workspaceApi.agentReferenceData(),
    ])
      .then(([profile, referenceData]) => {
        const isAdmissionManager = profile.data.role === "ADMISSION" &&
          profile.data.permissions["agents:manage"] !== undefined &&
          profile.data.permissions["agents:manage"] !== "NONE";
        setCanManageAgents(profile.data.role === "CRM_ORGANIZATION_ADMIN" || isAdmissionManager);
        setCanManageStudents(isAdmissionManager);
        setCanReadStudents(
          profile.data.role === "CRM_ORGANIZATION_ADMIN" ||
            profile.data.role === "ADMISSION",
        );
        setCountries(
          (referenceData.data?.countries ?? []).map((country) => ({
            ...country,
            isActive: true,
          })),
        );
        setColleges(referenceData.data?.colleges ?? []);
      })
      .catch((reason) =>
        setError(
          reason instanceof WorkspaceError && reason.status >= 500
            ? "Agent form reference data could not be loaded because the server returned an error. Check the API server log for details."
            : "Could not load Agent form reference data.",
        ),
      );
  }, []);

  const beginCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setNotice("");
    setShowForm(true);
  };
  const beginEdit = (agent: AgentRow) => {
    setEditingId(agent.id);
    setForm({
      name: agent.name,
      company: agent.company,
      handledBy: agent.handledBy,
      countryId: agent.countryId,
      collegeId: agent.collegeId,
    });
    setNotice("");
    setShowForm(true);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (editingId) await workspaceApi.updateAgent(editingId, form);
      else await workspaceApi.createAgent(form);
      setShowForm(false);
      setNotice(editingId ? "Agent updated." : "Agent added.");
      toast({ title: editingId ? "Agent updated" : "Agent added", tone: "success" });
      await load();
    } catch (reason) {
      const message = safeUserMessage(reason instanceof WorkspaceError ? reason.message : undefined, "Could not save Agent. Please try again.");
      setError(message); toast({ title: "Could not save Agent", description: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  const toggleStatus = async (agent: AgentRow) => {
    if (busy) return;
    if (agent.isActive && !(await confirm({ title: "Deactivate Agent", description: `Deactivate ${agent.name}?`, confirmLabel: "Deactivate" }))) return;
    setBusy(true);
    setError("");
    try {
      await workspaceApi.setAgentActive(agent.id, !agent.isActive);
      setNotice(agent.isActive ? "Agent deactivated." : "Agent activated.");
      toast({ title: agent.isActive ? "Agent deactivated" : "Agent activated", tone: "success" });
      await load();
    } catch (reason) {
      const message = safeUserMessage(reason instanceof WorkspaceError ? reason.message : undefined, "Could not change Agent status. Please try again.");
      setError(message); toast({ title: "Could not change Agent status", description: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 min-h-11 w-full rounded-lg border bg-white px-3 text-sm";
  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-teal-800">
        ADMISSION DEPARTMENT
      </p>
      <p className="mt-2 text-sm text-slate-500">
        Associate/Agent Students <span aria-hidden="true">/</span> Agent List
      </p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Agent List</h1>
          <p className="mt-1 text-slate-600">
            Manage agent reference records for your organization.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canReadStudents && (
            <Link
              href="/admission/associate-agent-students/students"
              className="rounded-lg border bg-white px-4 py-2.5 text-sm font-semibold text-teal-900"
            >
              Agent Students
            </Link>
          )}
          {canReadStudents && (
            <Link href="/admission/associate-agent-students/import" className="rounded-lg border bg-white px-4 py-2.5 text-sm font-semibold text-teal-900">
              CSV Import &amp; Review
            </Link>
          )}
          {canManageStudents && (
            <Link
              href="/admission/associate-agent-students/students/new"
              className="rounded-lg border bg-white px-4 py-2.5 text-sm font-semibold text-teal-900"
            >
              Add Agent Student
            </Link>
          )}
          {canManageAgents && (
            <button
              type="button"
              onClick={beginCreate}
              className="rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white"
            >
              Add Agent
            </button>
          )}
        </div>
      </div>
      {error && !listLoadFailed && (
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

      {showForm && canManageAgents && (
        <form onSubmit={save} className="mt-6 rounded-xl border bg-white p-5">
          <h2 className="text-lg font-semibold">
            {editingId ? "Edit Agent" : "Add Agent"}
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Input
                label="Agent Name"
                required
                maxLength={160}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            <Input
                label="Agent Company"
                required
                maxLength={200}
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
              />
            <Input
                label="Source (Handle By)"
                required
                maxLength={160}
                value={form.handledBy}
                onChange={(e) =>
                  setForm({ ...form, handledBy: e.target.value })
                }
              />
            <Select
                label="Country"
                value={form.countryId ?? ""}
                onChange={(e) =>
                  setForm({ ...form, countryId: e.target.value || null })
                }
              >
                <option value="">Select country (optional)</option>
                {countries.map((country) => (
                  <option key={country.id} value={country.id}>
                    {country.name}
                  </option>
                ))}
              </Select>
            <Select
                label="College/University"
                value={form.collegeId ?? ""}
                onChange={(e) =>
                  setForm({ ...form, collegeId: e.target.value || null })
                }
              >
                <option value="">Select college (optional)</option>
                {colleges.map((college) => (
                  <option key={college.id} value={college.id}>
                    {college.name}
                  </option>
                ))}
              </Select>
          </div>
          <div className="mt-5 flex gap-2">
                <Button
                  type="submit"
              disabled={busy}
                  loading={busy}
            >
              {busy ? "Saving…" : "Save Agent"}
                </Button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowForm(false)}
              className="rounded-lg border px-4 py-2 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <label className="mt-6 block max-w-lg text-sm">
        Search Agents
        <input
          className={field}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Search name, company, or source"
        />
      </label>
      <div className="mt-5 overflow-x-auto rounded-xl border bg-white">
        {listLoadFailed ? (
          <div role="alert" className="space-y-3 p-6 text-rose-800">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold"
            >
              Retry
            </button>
          </div>
        ) : loading ? (
          <p className="p-6 text-sm text-slate-500" role="status">
            Loading Agents…
          </p>
        ) : agents.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No Agents found.</p>
        ) : (
          <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                {[
                  "Agent Name",
                  "Company",
                  "Source (Handle By)",
                  "Country",
                  "College/University",
                  "Status",
                  "Total Students",
                  "Cancelled",
                  ...(canManageAgents ? ["Actions"] : []),
                ].map((label) => (
                  <th key={label} className="px-4 py-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {agents.map((agent) => (
                <tr key={agent.id} className="border-t">
                  <td className="px-4 py-3 font-medium">{agent.name}</td>
                  <td className="px-4 py-3">{agent.company}</td>
                  <td className="px-4 py-3">{agent.handledBy}</td>
                  <td className="px-4 py-3">{agent.country?.name ?? "—"}</td>
                  <td className="px-4 py-3">{agent.college?.name ?? "—"}</td>
                  <td className="px-4 py-3">
                    {agent.isActive ? "Active" : "Inactive"}
                  </td>
                  <td className="px-4 py-3">{agent.studentCount}</td>
                  <td className="px-4 py-3">{agent.cancelledCount}</td>
                  {canManageAgents && (
                    <td className="px-4 py-3">
                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={() => beginEdit(agent)}
                          className="text-teal-800 underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleStatus(agent)}
                          className="text-teal-800 underline"
                        >
                          {agent.isActive ? "Deactivate" : "Activate"}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between">
        <button
          type="button"
          disabled={page <= 1 || loading}
          onClick={() => setPage((value) => value - 1)}
          className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
        >
          Previous
        </button>
        <span className="text-sm text-slate-600">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages || loading}
          onClick={() => setPage((value) => value + 1)}
          className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  WorkspaceError,
  workspaceApi,
  type AgentStudentInput,
} from "../../../../../lib/crm-workspace";

type AgentOption = {
  id: string;
  name: string;
  company: string;
  handledBy: string;
  countryId: string | null;
  collegeId: string | null;
};
type References = {
  agents: AgentOption[];
  countries: Array<{ id: string; name: string }>;
  colleges: Array<{ id: string; name: string }>;
  states: Array<{ id: string; name: string; countryId: string }>;
  branches: Array<{ id: string; branchName: string; stateId: string }>;
  admissionEmployees: Array<{ id: string; name: string }>;
};
type Form = Omit<AgentStudentInput, "dob"> & { dob: string };
const blank: Form = {
  firstName: "",
  middleName: "",
  lastName: "",
  fatherName: "",
  phone: "",
  email: "",
  dob: "",
  gender: "",
  address: "",
  branchId: "",
  stateId: "",
  agentId: "",
  countryId: null,
  collegeId: null,
  assignedEmployeeId: "",
};

export default function AddAgentStudentPage() {
  const [references, setReferences] = useState<References | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [data, profile] = await Promise.all([
          workspaceApi.agentReferenceData(),
          workspaceApi.currentUser(),
        ]);
        if (!active) return;
        setReferences(data.data ?? null);
        if (profile.data.role === "ADMISSION")
          setForm((current) => ({
            ...current,
            assignedEmployeeId: profile.data.id,
          }));
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load student form options.",
          );
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const selectedAgent = references?.agents.find(
    (agent) => agent.id === form.agentId,
  );
  const states = references?.states ?? [];
  const branches = (references?.branches ?? []).filter(
    (branch) => branch.stateId === form.stateId,
  );
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const body: AgentStudentInput = {
        ...form,
        dob: form.dob,
        email: form.email?.trim() || undefined,
        middleName: form.middleName?.trim() || null,
        lastName: form.lastName?.trim() || null,
        fatherName: form.fatherName?.trim() || null,
        gender: form.gender?.trim() || null,
        address: form.address?.trim() || null,
      };
      const result = await workspaceApi.createAgentStudent(body);
      setSuccess(
        `Student added. Registration ID: ${result.data?.registrationId ?? "created"}. Registration payment is pending verification.`,
      );
      setForm({ ...blank, assignedEmployeeId: form.assignedEmployeeId });
    } catch (reason) {
      setError(
        reason instanceof WorkspaceError
          ? reason.message
          : reason instanceof Error
            ? reason.message
            : "Could not add Agent Student.",
      );
    } finally {
      setSaving(false);
    }
  };

  const input = "mt-1 min-h-11 w-full rounded-lg border bg-white px-3 text-sm";
  if (loading)
    return (
      <main className="mx-auto max-w-5xl p-8" role="status">
        Loading Agent Student form…
      </main>
    );
  return (
    <main className="mx-auto max-w-5xl">
      <Link
        href="/admission/associate-agent-students"
        className="text-sm text-teal-800 underline"
      >
        ← Agent List
      </Link>
      <p className="mt-5 text-sm font-semibold text-teal-800">
        ADMISSION DEPARTMENT
      </p>
      <h1 className="mt-1 text-3xl font-bold">Add Agent Student</h1>
      <p className="mt-2 text-sm text-slate-600">
        A possible identity match will be shown for review; no existing record
        will be changed.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-5 whitespace-pre-wrap rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      {success && (
        <p
          role="status"
          className="mt-5 rounded-xl bg-emerald-50 p-4 text-emerald-800"
        >
          {success}{" "}
          <Link
            className="ml-2 underline"
            href="/admission/associate-agent-students/students"
          >
            View Agent Students
          </Link>
        </p>
      )}
      <form
        onSubmit={submit}
        className="mt-5 space-y-6 rounded-xl border bg-white p-5"
      >
        <section>
          <h2 className="font-semibold">Student Information</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="text-sm">
              First Name *
              <input
                className={input}
                required
                maxLength={120}
                value={form.firstName}
                onChange={(e) => set("firstName", e.target.value)}
              />
            </label>
            <label className="text-sm">
              Middle Name
              <input
                className={input}
                maxLength={120}
                value={form.middleName ?? ""}
                onChange={(e) => set("middleName", e.target.value)}
              />
            </label>
            <label className="text-sm">
              Last Name
              <input
                className={input}
                maxLength={120}
                value={form.lastName ?? ""}
                onChange={(e) => set("lastName", e.target.value)}
              />
            </label>
            <label className="text-sm">
              Father Name
              <input
                className={input}
                maxLength={200}
                value={form.fatherName ?? ""}
                onChange={(e) => set("fatherName", e.target.value)}
              />
            </label>
            <label className="text-sm">
              Mobile *
              <input
                className={input}
                required
                type="tel"
                maxLength={40}
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
              />
            </label>
            <label className="text-sm">
              Email
              <input
                className={input}
                type="email"
                maxLength={254}
                value={form.email ?? ""}
                onChange={(e) => set("email", e.target.value)}
              />
            </label>
            <label className="text-sm">
              Date of Birth *
              <input
                className={input}
                required
                type="date"
                value={form.dob}
                onChange={(e) => set("dob", e.target.value)}
              />
            </label>
            <label className="text-sm">
              Gender
              <input
                className={input}
                maxLength={40}
                value={form.gender ?? ""}
                onChange={(e) => set("gender", e.target.value)}
              />
            </label>
            <label className="text-sm md:col-span-2">
              Address
              <textarea
                className={`${input} min-h-20 py-3`}
                maxLength={1000}
                value={form.address ?? ""}
                onChange={(e) => set("address", e.target.value)}
              />
            </label>
            <label className="text-sm">
              State *
              <select
                className={input}
                required
                value={form.stateId}
                onChange={(e) => {
                  set("stateId", e.target.value);
                  set("branchId", "");
                }}
              >
                <option value="">Select state</option>
                {states.map((state) => (
                  <option key={state.id} value={state.id}>
                    {state.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Branch *
              <select
                className={input}
                required
                value={form.branchId}
                onChange={(e) => set("branchId", e.target.value)}
              >
                <option value="">Select branch</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branchName}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
        <section>
          <h2 className="font-semibold">Additional Information</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="text-sm">
              Agent Name *
              <select
                className={input}
                required
                value={form.agentId}
                onChange={(e) => {
                  const agent = references?.agents.find(
                    (row) => row.id === e.target.value,
                  );
                  setForm((current) => ({
                    ...current,
                    agentId: e.target.value,
                    countryId: agent?.countryId ?? null,
                    collegeId: agent?.collegeId ?? null,
                  }));
                }}
              >
                <option value="">Select active Agent</option>
                {references?.agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Agent Company
              <input
                className={`${input} bg-slate-50`}
                readOnly
                value={selectedAgent?.company ?? ""}
              />
            </label>
            <label className="text-sm">
              Source (Handle By)
              <input
                className={`${input} bg-slate-50`}
                readOnly
                value={selectedAgent?.handledBy ?? ""}
              />
            </label>
            <label className="text-sm">
              Country
              <select
                className={input}
                value={form.countryId ?? ""}
                onChange={(e) => set("countryId", e.target.value || null)}
              >
                <option value="">Select country (optional)</option>
                {references?.countries.map((country) => (
                  <option key={country.id} value={country.id}>
                    {country.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              College/University
              <select
                className={input}
                value={form.collegeId ?? ""}
                onChange={(e) => set("collegeId", e.target.value || null)}
              >
                <option value="">Select college (optional)</option>
                {references?.colleges.map((college) => (
                  <option key={college.id} value={college.id}>
                    {college.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              Assigned Admission Employee *
              <select
                className={input}
                required
                value={form.assignedEmployeeId ?? ""}
                onChange={(e) => set("assignedEmployeeId", e.target.value)}
              >
                <option value="">Select Admission employee</option>
                {references?.admissionEmployees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>
        <div className="flex gap-2">
          <button
            disabled={
              saving ||
              !references?.agents.length ||
              !references?.admissionEmployees.length
            }
            className="rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white"
          >
            {saving ? "Saving…" : "Add Student"}
          </button>
          <Link
            href="/admission/associate-agent-students/students"
            className="rounded-lg border px-4 py-2.5 text-sm"
          >
            Cancel
          </Link>
        </div>
      </form>
    </main>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { isForbiddenWorkspaceError, workspaceApi } from "../../../lib/crm-workspace";

type Row = {
  id: string;
  preference: number;
  updatedAt: string;
  status: { code: string; label: string } | null;
  college: { id: string; name: string };
  student: {
    id: string;
    fullName: string;
    registrationId: string;
    phone: string;
  };
};
const badge = (status: string) =>
  status === "REJECTED"
    ? "bg-rose-100 text-rose-800"
    : status === "ADMISSION_LETTER_RECEIVED"
      ? "bg-emerald-100 text-emerald-800"
      : status === "UNDER_COLLEGE_REVIEW"
        ? "bg-amber-100 text-amber-800"
        : "bg-slate-100 text-slate-700";
export default function AdmissionStudentsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [preference, setPreference] = useState("");
  const [status, setStatus] = useState("");
  const [colleges, setColleges] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [r, c] = await Promise.all([
        workspaceApi.admissionApplications({
          search: search.trim() || undefined,
          collegeId: collegeId || undefined,
          preference: preference ? Number(preference) : undefined,
          status: status || undefined,
          page,
          pageSize: 20,
        }),
        workspaceApi.admissionColleges(),
      ]);
      setRows(r.data as Row[]);
      setPages(Math.max(1, r.meta?.totalPages ?? 1));
      setColleges(c.data ?? []);
    } catch (e) {
      if (!isForbiddenWorkspaceError(e))
        setError(e instanceof Error ? e.message : "Could not load applications.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [search, collegeId, preference, status, page]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  const reset = () => setPage(1);
  return (
    <div className="mx-auto max-w-7xl">
      <div>
        <p className="text-sm font-semibold text-teal-800">
          ADMISSION DEPARTMENT
        </p>
        <h1 className="mt-1 text-3xl font-bold">Students</h1>
        <p className="mt-2 text-slate-600">
          Students with applications assigned to you.
        </p>
      </div>
      <section className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 shadow-sm md:grid-cols-4">
        <input
          aria-label="Search students"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            reset();
          }}
          placeholder="Search name or registration ID"
          className="min-h-11 rounded-lg border px-3 text-sm"
        />
        <select
          aria-label="Filter college"
          value={collegeId}
          onChange={(e) => {
            setCollegeId(e.target.value);
            reset();
          }}
          className="min-h-11 rounded-lg border px-3 text-sm"
        >
          <option value="">All assigned colleges</option>
          {colleges.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter preference"
          value={preference}
          onChange={(e) => {
            setPreference(e.target.value);
            reset();
          }}
          className="min-h-11 rounded-lg border px-3 text-sm"
        >
          <option value="">All preferences</option>
          <option value="1">First preference</option>
          <option value="2">Second preference</option>
        </select>
        <select
          aria-label="Filter status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            reset();
          }}
          className="min-h-11 rounded-lg border px-3 text-sm"
        >
          <option value="">All statuses</option>
          {[
            "CREATED",
            "DOCUMENTS_PENDING",
            "READY_FOR_SUBMISSION",
            "APPLIED",
            "UNDER_COLLEGE_REVIEW",
            "ADMISSION_LETTER_RECEIVED",
            "REJECTED",
            "ON_HOLD",
          ].map((s) => (
            <option key={s} value={s}>
              {s.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </section>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      <div className="mt-5 overflow-hidden rounded-2xl border bg-white shadow-sm">
        {loading ? (
          <p role="status" className="p-8 text-slate-500">
            Loading students…
          </p>
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-slate-500">
            No assigned applications match these filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {[
                    "Student",
                    "College",
                    "Preference",
                    "Status",
                    "Updated",
                    "Action",
                  ].map((x) => (
                    <th key={x} className="px-5 py-4">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t hover:bg-slate-50">
                    <td className="px-5 py-4">
                      <Link
                        href={`/admission/students/${encodeURIComponent(row.id)}`}
                        className="font-semibold text-teal-900 hover:underline"
                      >
                        {row.student.fullName}
                      </Link>
                      <p className="mt-1 text-xs text-slate-500">
                        {row.student.registrationId} · {row.student.phone}
                      </p>
                    </td>
                    <td className="px-5 py-4">{row.college.name}</td>
                    <td className="px-5 py-4">
                      {row.preference === 1 ? "First" : "Second"}
                    </td>
                    <td className="px-5 py-4">
                      <span
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold ${badge(row.status?.code ?? "")}`}
                      >
                        {row.status?.label ?? "Created"}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-slate-500">
                      {new Date(row.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-4">
                      <Link
                        href={`/admission/students/${encodeURIComponent(row.id)}`}
                        aria-label={`Update status for ${row.student.fullName} at ${row.college.name}`}
                        className="inline-flex min-h-9 items-center rounded-lg border border-teal-200 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                      >
                        Update status
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between">
        <button
          disabled={page <= 1 || loading}
          onClick={() => setPage((p) => p - 1)}
          className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
        >
          Previous
        </button>
        <span className="text-sm text-slate-600">
          Page {page} of {pages}
        </span>
        <button
          disabled={page >= pages || loading}
          onClick={() => setPage((p) => p + 1)}
          className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}

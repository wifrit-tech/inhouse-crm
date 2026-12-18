"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { workspaceApi } from "../../../lib/crm-workspace";

type Student = {
  id: string;
  fullName: string;
  registrationId: string;
  email: string | null;
  phone: string;
  createdAt: string;
  course: string | null;
  status: string;
  lead?: { course: string | null };
};
const pageSize = 20;

export default function StaffStudentsPage() {
  const [items, setItems] = useState<Student[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await workspaceApi.staffStudents({
        search: search.trim() || undefined,
        page,
        pageSize,
      });
      setItems(r.data ?? []);
      setTotalPages(Math.max(1, r.meta?.totalPages ?? 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load students.");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [search, page]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <main className="mx-auto max-w-7xl p-4 md:p-8">
      <h1 className="text-2xl font-semibold">Students</h1>
      <p className="mt-1 text-sm text-slate-500">
        Registered students in your access scope
      </p>
      <label className="mt-5 block max-w-lg">
        <span className="sr-only">Search by name, phone, or Student ID</span>
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search name, phone, or Student ID"
          className="min-h-11 w-full rounded-lg border bg-white px-3 text-sm"
        />
      </label>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </p>
      )}
      <div className="mt-5 overflow-x-auto rounded-xl border bg-white">
        {loading ? (
          <p className="p-6 text-sm text-slate-500" role="status">
            Loading students…
          </p>
        ) : items.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">
            No registered students found.
          </p>
        ) : (
          <table className="w-full min-w-[950px] border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                {[
                  "Student ID",
                  "Name",
                  "Phone",
                  "Course",
                  "Registration Date",
                  "Registration Time",
                  "Status",
                ].map((label) => (
                  <th key={label} className="px-4 py-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((student) => {
                const date = new Intl.DateTimeFormat("en-IN", {
                  timeZone: "Asia/Kolkata",
                  dateStyle: "medium",
                }).format(new Date(student.createdAt));
                const time = new Intl.DateTimeFormat("en-IN", {
                  timeZone: "Asia/Kolkata",
                  timeStyle: "medium",
                }).format(new Date(student.createdAt));
                return (
                  <tr key={student.id} className="border-t hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link
                        className="font-medium text-teal-800 hover:underline"
                        href={`/dashboard/students/${encodeURIComponent(student.id)}`}
                      >
                        {student.registrationId}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{student.fullName}</td>
                    <td className="px-4 py-3">{student.phone}</td>
                    <td className="px-4 py-3">
                      {student.lead?.course || student.course || "—"}
                    </td>
                    <td className="px-4 py-3">{date}</td>
                    <td className="px-4 py-3">{time} IST</td>
                    <td className="px-4 py-3">{student.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-4 flex items-center justify-between">
        <button
          type="button"
          className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
          disabled={page <= 1 || loading}
          onClick={() => setPage((p) => p - 1)}
        >
          Previous
        </button>
        <span className="text-sm text-slate-600">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          className="rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
          disabled={page >= totalPages || loading}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </button>
      </div>
    </main>
  );
}

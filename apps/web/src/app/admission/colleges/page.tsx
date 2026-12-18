"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { admissionCollegesViewState } from "../../../lib/admission-colleges-state";
import { isForbiddenWorkspaceError, workspaceApi } from "../../../lib/crm-workspace";

export default function AdmissionCollegesPage() {
  const [items, setItems] = useState<
    Array<{ id: string; name: string; city: string; country: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void workspaceApi
      .admissionColleges()
      .then((r) => {
        if (active) setItems(r.data ?? []);
      })
      .catch((e) => {
        if (active && !isForbiddenWorkspaceError(e))
          setError(e instanceof Error ? e.message : "Could not load colleges.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const viewState = admissionCollegesViewState(items, loading, error);
  return (
    <div className="mx-auto max-w-6xl">
      <p className="text-sm font-semibold text-teal-800">
        ADMISSION DEPARTMENT
      </p>
      <h1 className="mt-1 text-3xl font-bold">Colleges</h1>
      <p className="mt-2 text-slate-600">Colleges assigned to your account.</p>
      {viewState === "error" && (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      {viewState === "loading" ? (
        <p role="status" className="mt-5 rounded-xl bg-white p-6">
          Loading colleges…
        </p>
      ) : viewState === "empty" ? (
        <p className="mt-5 rounded-xl border border-dashed bg-white p-10 text-center text-slate-500">
          No colleges are assigned to you.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((college) => (
            <Link
              key={college.id}
              href={`/admission/colleges/${encodeURIComponent(college.id)}`}
              className="rounded-2xl border bg-white p-5 shadow-sm transition hover:shadow"
            >
              <span className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                {college.country}
              </span>
              <h2 className="mt-2 text-lg font-semibold">{college.name}</h2>
              <p className="mt-1 text-sm text-slate-500">{college.city}</p>
              <span className="mt-5 inline-block text-sm font-semibold text-teal-800">
                View students →
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { groupVisibleApplicationsByStudent } from "../../lib/admission-overview";
import { isForbiddenWorkspaceError, workspaceApi } from "../../lib/crm-workspace";

type Overview = {
  total: number;
  statusSummary: Record<string, number>;
  applications: Array<{
    id: string;
    student: { id: string; fullName: string; registrationId: string };
    college: { id: string; name: string };
    preference: number;
    status: string;
    examStatus: string;
  }>;
  colleges: Array<{
    id: string;
    name: string;
    total: number;
    firstPreference: number;
    secondPreference: number;
  }>;
};
const labels: Record<string, string> = {
  notApplied: "Not applied",
  applied: "Applied",
  underReview: "Under review",
  letterReceived: "Letter received",
  rejected: "Rejected",
  examPending: "Exam pending",
  examPassed: "Exam passed",
};
export default function AdmissionOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void workspaceApi
      .admissionOverview()
      .then((r) => {
        if (active) setData(r.data as Overview);
      })
      .catch((e) => {
        if (active && !isForbiddenWorkspaceError(e))
          setError(e instanceof Error ? e.message : "Could not load overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const students = groupVisibleApplicationsByStudent(data?.applications ?? []);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="mb-7">
        <p className="text-sm font-semibold text-teal-800">
          ADMISSION DEPARTMENT
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Overview</h1>
        <p className="mt-2 text-slate-600">
          Your assigned applications and current admission progress.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status" className="rounded-xl bg-white p-6">
          Loading admission overview…
        </p>
      ) : (
        data && (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <article className="rounded-2xl bg-[#123c4d] p-5 text-white">
                <p className="text-sm text-teal-100">Assigned applications</p>
                <p className="mt-3 text-4xl font-semibold">{data.total}</p>
              </article>
              {Object.entries(data.statusSummary).map(([key, value]) => (
                <article
                  key={key}
                  className="rounded-2xl border bg-white p-5 shadow-sm"
                >
                  <p className="text-sm text-slate-500">{labels[key] ?? key}</p>
                  <p className="mt-3 text-3xl font-semibold">{value}</p>
                </article>
              ))}
            </section>
            <section className="mt-8">
              <div className="mb-4 flex items-end justify-between">
                <div>
                  <h2 className="text-xl font-semibold">Assigned colleges</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Application counts by preference
                  </p>
                </div>
                <Link
                  className="text-sm font-semibold text-teal-800 hover:underline"
                  href="/admission/colleges"
                >
                  All colleges →
                </Link>
              </div>
              {data.colleges.length === 0 ? (
                <p className="rounded-xl border border-dashed bg-white p-8 text-center text-slate-500">
                  No colleges are assigned to your account.
                </p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {data.colleges.map((college) => (
                    <Link
                      key={college.id}
                      href={`/admission/colleges/${encodeURIComponent(college.id)}`}
                      className="rounded-2xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{college.name}</h3>
                          <p className="mt-1 text-sm text-slate-500">
                            {college.total} applications
                          </p>
                        </div>
                        <span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-semibold text-teal-800">
                          {college.total}
                        </span>
                      </div>
                      <div className="mt-5 flex gap-3 text-xs">
                        <span className="rounded-full bg-blue-50 px-3 py-1.5 text-blue-800">
                          First preference · {college.firstPreference}
                        </span>
                        <span className="rounded-full bg-violet-50 px-3 py-1.5 text-violet-800">
                          Second · {college.secondPreference}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
            <section className="mt-4">
              <h2 className="mb-4 text-xl font-semibold">Assigned students</h2>
              {students.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-7 text-center text-slate-500">
                  No assigned applications yet.
                </p>
              ) : (
                <div className="space-y-4">
                  {students.map(({ student, applications }) => (
                    <article
                      key={student.id}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                    >
                      <div className="border-b border-slate-100 bg-gradient-to-r from-teal-50 to-white px-5 py-4 sm:px-6">
                        <Link
                          className="font-semibold text-slate-900 hover:text-teal-800"
                          href={`/admission/students/${encodeURIComponent(applications[0]!.id)}`}
                        >
                          {student.fullName}
                        </Link>
                        <p className="mt-1 text-sm text-slate-500">
                          {student.registrationId}
                        </p>
                      </div>
                      <div className="divide-y divide-slate-100 px-5 sm:px-6">
                        {applications.map((application) => (
                          <div
                            key={application.id}
                            className="grid gap-2 py-4 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                          >
                            <div>
                              <p className="font-medium text-slate-900">
                                {application.college.name}
                              </p>
                              <p className="mt-1 text-slate-500">
                                {application.preference === 1
                                  ? "First preference"
                                  : "Second preference"}
                              </p>
                            </div>
                            <span className="w-fit rounded-full bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800">
                              {application.status.replaceAll("_", " ")}
                            </span>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}

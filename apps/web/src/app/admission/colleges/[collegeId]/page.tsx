"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isForbiddenWorkspaceError, workspaceApi } from "../../../../lib/crm-workspace";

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
export default function AdmissionCollegeStudentsPage() {
  const { id: unused } = { id: "" };
  void unused;
  const params = useParams<{ collegeId: string }>();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void Promise.all([
      workspaceApi.admissionApplications({
        collegeId: params.collegeId,
        pageSize: 100,
      }),
      workspaceApi.admissionColleges(),
    ])
      .then(([r, c]) => {
        if (!active) return;
        setRows(r.data as Row[]);
        setName(
          c.data?.find((x) => x.id === params.collegeId)?.name ?? "College",
        );
      })
      .catch((e) => {
        if (active && !isForbiddenWorkspaceError(e))
          setError(
            e instanceof Error
              ? e.message
              : "Could not load college applications.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params.collegeId]);
  return (
    <div className="mx-auto max-w-6xl">
      <button
        onClick={() => router.push("/admission/colleges")}
        className="text-sm font-semibold text-teal-800"
      >
        ← Colleges
      </button>
      <h1 className="mt-4 text-3xl font-bold">{name}</h1>
      <p className="mt-2 text-slate-600">Assigned student applications</p>
      {error && (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      <div className="mt-6 overflow-hidden rounded-2xl border bg-white">
        {loading ? (
          <p role="status" className="p-7">
            Loading applications…
          </p>
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-slate-500">
            No assigned applications for this college.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  {["Student", "Preference", "Status"].map((x) => (
                    <th key={x} className="px-5 py-4">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() =>
                      router.push(
                        `/admission/students/${encodeURIComponent(r.id)}`,
                      )
                    }
                    className="cursor-pointer border-t hover:bg-slate-50"
                  >
                    <td className="px-5 py-4 font-medium">
                      {r.student.fullName}
                      <p className="mt-1 text-xs text-slate-500">
                        {r.student.registrationId} · {r.student.phone}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      {r.preference === 1
                        ? "First preference"
                        : "Second preference"}
                    </td>
                    <td className="px-5 py-4">
                      {r.status?.label ?? "Created"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

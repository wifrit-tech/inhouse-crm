"use client";

import { useEffect, useState } from "react";
import { isForbiddenWorkspaceError, workspaceApi } from "../../../lib/crm-workspace";
type Profile = {
  name: string;
  email: string;
  role: string;
  branchLinks: Array<{ branch: { branchName: string } }>;
  colleges: Array<{ id: string; name: string; city: string; country: string }>;
};
export default function AdmissionProfilePage() {
  const [data, setData] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  useEffect(() => {
    let active = true;
    void workspaceApi
      .admissionProfile()
      .then((r) => {
        if (active) setData(r.data as Profile);
      })
      .catch((e) => {
        if (active) {
          if (isForbiddenWorkspaceError(e)) setForbidden(true);
          else
            setError(
              e instanceof Error ? e.message : "Could not load profile.",
            );
        }
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-semibold text-teal-800">
        ADMISSION DEPARTMENT
      </p>
      <h1 className="mt-1 text-3xl font-bold">Profile</h1>
      {error && (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800"
        >
          {error}
        </p>
      )}
      {!data && !error && !forbidden ? (
        <p role="status" className="mt-5 rounded-xl bg-white p-6">
          Loading profile…
        </p>
      ) : forbidden ? (
        <p role="status" className="mt-5 rounded-xl bg-white p-6 text-slate-600">
          Profile details are unavailable for this account.
        </p>
      ) : (
        data && (
          <section className="mt-6 rounded-2xl border bg-white p-6 shadow-sm">
            <dl className="grid gap-5 sm:grid-cols-2">
              {[
                ["Name", data.name],
                ["Email", data.email],
                ["Role", data.role.replaceAll("_", " ")],
                [
                  "Branch",
                  data.branchLinks.map((x) => x.branch.branchName).join(", ") ||
                    "Not assigned",
                ],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {k}
                  </dt>
                  <dd className="mt-2 font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-7 border-t pt-5">
              <h2 className="font-semibold">Assigned colleges</h2>
              {data.colleges.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  No colleges assigned.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {data.colleges.map((c) => (
                    <li
                      key={c.id}
                      className="rounded-lg bg-slate-50 px-3 py-2 text-sm"
                    >
                      {c.name} · {c.city}, {c.country}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )
      )}
    </div>
  );
}

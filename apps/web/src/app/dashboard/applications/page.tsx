"use client";

import { useEffect, useState } from "react";
import { workspaceApi } from "../../../lib/crm-workspace";

export default function ApplicationsPage() {
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    workspaceApi.currentUser().then((profile) => {
      setLoading(false);
    }).catch(() => {
      setLoading(false);
    });
  }, []);

  if (loading) {
    return <main className="mx-auto max-w-md p-8 text-center text-slate-500">Loading…</main>;
  }

  return (
    <main className="mx-auto max-w-2xl p-8 md:p-12 bg-white">
      <header className="mb-6">
        <h1 className="font-2xl font-semibold">Applications</h1>
        <button
          onClick={() => window.location.href = "/dashboard"}
          className="text-sm text-slate-500 hover:text-slate-700"
        >
          ← Back to Dashboard
        </button>
      </header>

      <div className="bg-slate-50 rounded-xl p-6 md:p-8">
        <h2 className="font-semibold mb-3">Coming soon</h2>
        <p className="text-slate-500">
          The Applications feature is coming soon. This functionality will allow
          you to manage college applications and admission processes.
        </p>
      </div>
    </main>
  );
}
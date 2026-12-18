"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { workspaceApi, type AgentStudentImportBatchRow } from "../../../../lib/crm-workspace";

type ReferenceData = { agents: Array<{ id: string; name: string; company: string }>; admissionEmployees: Array<{ id: string; name: string }> };
type BatchDetail = AgentStudentImportBatchRow & { rows: Array<{ id: string; rowNumber: number; status: string; errorText: string | null; rawValues: Record<string, string> }> };

const sampleCsv = "First Name,Middle Name,Last Name,Father Name,Mobile,Email,Date of Birth,Gender,Address,Branch ID or name,State ID or name,Country,College,Agent (optional)\nAsha,,Rao,Parent,+919876543210,asha@example.com,2005-06-12,Female,Address,branch-id,state-id,India,Example University,\n";

export default function AgentStudentImportPage() {
  const [references, setReferences] = useState<ReferenceData>({ agents: [], admissionEmployees: [] });
  const [canManage, setCanManage] = useState(false);
  const [canImport, setCanImport] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [agentId, setAgentId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [batches, setBatches] = useState<AgentStudentImportBatchRow[]>([]);
  const [selected, setSelected] = useState<BatchDetail | null>(null);
  const [summary, setSummary] = useState<{ total: number; imported: number; review: number; invalid: number; failed: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const result = await workspaceApi.agentStudentImportBatches();
    setBatches(result.data ?? []);
  }, []);
  useEffect(() => {
    void Promise.all([workspaceApi.currentUser(), workspaceApi.agentReferenceData(), load()]).then(([profile, refs]) => {
      const manageable = profile.data.role === "ADMISSION" && Boolean(profile.data.permissions["agents:manage"] && profile.data.permissions["agents:manage"] !== "NONE");
      setCanManage(manageable);
      setCanImport(profile.data.role === "ADMISSION");
      setReferences({ agents: refs.data?.agents ?? [], admissionEmployees: refs.data?.admissionEmployees ?? [] });
      if (!manageable) setAssigneeId(profile.data.id);
    }).catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load import data."));
  }, [load]);

  const chooseBatch = async (id: string) => {
    try { setSelected((await workspaceApi.agentStudentImportBatch(id)).data as BatchDetail); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load import details."); }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || !agentId) return;
    setBusy(true); setError(""); setSelected(null);
    try {
      const result = await workspaceApi.importAgentStudents(file, agentId, canManage ? assigneeId || undefined : undefined);
      setSummary(result.data ?? null);
      await load();
      if (result.data?.batchId) await chooseBatch(result.data.batchId);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "CSV import failed."); }
    finally { setBusy(false); }
  };
  const downloadSample = () => {
    const url = URL.createObjectURL(new Blob([sampleCsv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "agent-student-import-sample.csv"; link.click(); URL.revokeObjectURL(url);
  };
  const field = "mt-1 min-h-11 w-full rounded-lg border bg-white px-3 text-sm";

  return <div className="mx-auto max-w-7xl">
    <p className="text-sm font-semibold text-teal-800">ADMISSION DEPARTMENT</p>
    <p className="mt-2 text-sm text-slate-500">Associate/Agent Students / CSV Import</p>
    <div className="mt-1 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl font-bold">Agent Student CSV Import</h1><p className="mt-1 text-slate-600">Matched identities are held for review; original Student data is never overwritten.</p></div><div className="flex gap-2"><Link href="/admission/associate-agent-students" className="rounded-lg border px-4 py-2.5 text-sm font-semibold">Agent List</Link><Link href="/admission/associate-agent-students/import/duplicate-review" className="rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white">Duplicate Review</Link></div></div>
    {error && <p role="alert" className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800">{error}</p>}
    {canImport && <form onSubmit={submit} className="mt-6 grid gap-4 rounded-xl border bg-white p-5 md:grid-cols-3">
      <label className="text-sm">Default Agent *<select className={field} required value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">Select active Agent</option>{references.agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name} — {agent.company}</option>)}</select></label>
      {canManage && <label className="text-sm">Default Admission Assignee<select className={field} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}><option value="">Myself</option>{references.admissionEmployees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>}
      <label className="text-sm">CSV file *<input className={field} required type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      <div className="flex items-end gap-2"><button type="button" onClick={downloadSample} className="rounded-lg border px-4 py-2.5 text-sm font-semibold">Download sample</button><button disabled={busy || !file} className="rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Processing…" : "Upload CSV"}</button></div>
      <p className="text-xs text-slate-500 md:col-span-3">Required columns: First Name, Mobile, Date of Birth, Branch and State. Optional Agent column accepts an Agent ID or exact name.</p>
    </form>}
    {summary && <section className="mt-5 rounded-xl border bg-white p-5"><h2 className="font-semibold">Latest import summary</h2><div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">{[["Total",summary.total],["Imported",summary.imported],["Review",summary.review],["Invalid",summary.invalid],["Failed",summary.failed]].map(([label,value])=><p key={String(label)} className="rounded-lg bg-slate-50 p-3 text-sm">{label}: <strong>{value}</strong></p>)}</div></section>}
    <section className="mt-7 grid gap-5 lg:grid-cols-2"><div className="rounded-xl border bg-white p-5"><h2 className="text-lg font-semibold">Upload history</h2>{batches.length ? <ul className="mt-3 divide-y">{batches.map((batch)=><li key={batch.id} className="flex items-center justify-between gap-3 py-3 text-sm"><span>{batch.sourceFileName}<span className="block text-xs text-slate-500">{new Date(batch.createdAt).toLocaleString()} · {batch.importedCount} imported · {batch.reviewCount} review · {batch.invalidCount + batch.failedCount} errors</span></span><button className="text-teal-800 underline" onClick={()=>void chooseBatch(batch.id)}>View rows</button></li>)}</ul>:<p className="mt-3 text-sm text-slate-500">No imports yet.</p>}</div>
    <div className="rounded-xl border bg-white p-5"><h2 className="text-lg font-semibold">Row results</h2>{selected ? <><p className="mt-1 text-sm text-slate-500">{selected.sourceFileName} · {selected.totalRows} rows</p><div className="mt-3 max-h-[28rem] overflow-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b"><th className="py-2">Row</th><th>Status</th><th>Details</th></tr></thead><tbody>{selected.rows.map((row)=><tr key={row.id} className="border-b align-top"><td className="py-2">{row.rowNumber}</td><td>{row.status}</td><td className="py-2">{row.errorText ?? (row.status === "REVIEW" ? "Identity match requires manual review." : "—")}</td></tr>)}</tbody></table></div></>:<p className="mt-3 text-sm text-slate-500">Choose an import to view row outcomes.</p>}</div></section>
  </div>;
}

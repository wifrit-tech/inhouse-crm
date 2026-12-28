"use client";

import { useCallback, useState } from "react";
import { Eye, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { studentsApi } from "@/lib/api";
import { openBlob, unwrapData } from "@/lib/api-client";
import type { StudentPortalData } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

type FilePortalData = StudentPortalData & { documentTypes?: Array<{ id: string; code?: string; label: string; isRequired?: boolean }> };
export default function FileUploadPage() {
  const [portal, setPortal] = useState<FilePortalData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<FilePortalData>(await studentsApi.portalMe());
      if (run.isCurrent()) setPortal(data);
    } catch { if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load your documents"); }
  }, [toast]);
  const reload = useLiveData(load);
  const docs = portal?.documents || [];
  const docTypes = portal?.documentTypes || [];
  const typeIdOf = (doc: (typeof docs)[number]) => doc.docType && typeof doc.docType === "object" ? doc.docType.id : undefined;
  const uploaded = (typeId: string) => docs.find((doc) => typeIdOf(doc) === typeId);
  const upload = async (typeId: string, file?: File) => {
    if (!file) return;
    setBusy(typeId);
    try { await studentsApi.uploadDocument(file, "UPLOAD", typeId); toast.success("Document uploaded"); await reload(); }
    catch (error) { toast.error("Upload failed", error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(null); }
  };
  return <div className="space-y-5"><div><h2 className="text-2xl font-semibold text-ink">File Upload</h2><p className="mt-1 text-sm text-ink-secondary">Upload and review your academic and personal documents.</p></div>
    <Card className="overflow-hidden p-4 sm:p-5"><div className="mb-3 grid grid-cols-[minmax(130px,1.2fr)_minmax(100px,1fr)_minmax(90px,.7fr)_minmax(110px,.7fr)] gap-3 border-b border-borderline bg-subtle px-3 py-3 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary"><span>Document Type</span><span>Progress</span><span>Status</span><span>Action</span></div>
      {docTypes.length ? docTypes.map((type) => { const doc = uploaded(type.id); const statusCode = String(typeof doc?.status === "object" ? doc.status?.code || doc.status?.label : doc?.status || "").toUpperCase(); const verified = statusCode === "VERIFIED" || statusCode === "APPROVED"; const percentage = doc ? 100 : 0; return <div key={type.id} className="grid grid-cols-[minmax(130px,1.2fr)_minmax(100px,1fr)_minmax(90px,.7fr)_minmax(110px,.7fr)] items-center gap-3 border-b border-borderline px-3 py-3 text-xs sm:text-sm">
        <span className="font-medium text-ink">{type.label}{type.isRequired ? " *" : ""}</span><span className="flex items-center gap-2"><span className="h-2 flex-1 rounded-full bg-slate-200"><span className={`block h-full rounded-full ${verified ? "bg-emerald-500" : "bg-brand"}`} style={{ width: `${percentage}%` }} /></span><span>{percentage}%</span></span><span className="text-ink-secondary">{doc ? (verified ? "Verified" : typeof doc.status === "object" ? doc.status?.label || "Pending" : doc.status || "Pending") : "Pending"}</span>
        <span className="flex flex-wrap items-center gap-2">{doc?.fileUrl && <button className="inline-flex items-center gap-1 text-emerald-700" onClick={() => void openBlob(doc.fileUrl!)}><Eye className="h-4 w-4" />Preview</button>}<label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-brand px-2.5 py-2 text-xs font-medium text-white"><Upload className="h-3.5 w-3.5" />{busy === type.id ? "Uploading…" : "Upload File"}<input type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" disabled={busy === type.id} onChange={(event) => { void upload(type.id, event.target.files?.[0]); event.target.value = ""; }} /></label></span>
      </div>; }) : <p className="p-4 text-sm text-ink-muted">Document types are not available.</p>}
      {docs.filter((doc) => !typeIdOf(doc) || !docTypes.some((type) => type.id === typeIdOf(doc))).map((doc) => <div key={doc.id} className="flex justify-between border-b border-borderline px-3 py-3 text-sm"><span>{doc.fileName || "Document"}</span><span>{typeof doc.status === "object" ? doc.status?.label : doc.status || "Pending"}{doc.fileUrl && <button className="ml-4 text-brand" onClick={() => void openBlob(doc.fileUrl!)}>Preview</button>}</span></div>)}
      <p className="px-3 pt-4 text-xs text-ink-muted">Maximum 200 KB. PDF, JPG, PNG, DOC, and DOCX supported. DOC and DOCX cannot be previewed in the portal.</p>
    </Card>
  </div>;
}

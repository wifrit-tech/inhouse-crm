"use client";

import { useCallback, useState } from "react";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { studentsApi } from "@/lib/api";
import { DOCUMENT_UPLOAD_HINT, DocumentPreviewButton, DocumentUploadButton, useDocumentUpload } from "@/features/students/DocumentUploadButton";
import { openBlob, unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { StudentPortalData } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

type FilePortalData = StudentPortalData & { documentTypes?: Array<{ id: string; code?: string; label: string; isRequired?: boolean }> };
type PortalDocument = NonNullable<StudentPortalData["documents"]>[number];

const ROW = "grid grid-cols-[minmax(150px,1.3fr)_minmax(110px,1fr)_minmax(90px,.7fr)_180px] items-center gap-3 border-b border-borderline px-3 py-3";
const statusLabel = (doc: PortalDocument) => (typeof doc.status === "object" ? doc.status?.label : doc.status) || "Pending";

export default function FileUploadPage() {
  const [portal, setPortal] = useState<FilePortalData | null>(null);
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
  const uploads = useDocumentUpload(
    (typeId, file, onProgress) => studentsApi.uploadDocument(file, "UPLOAD", typeId, onProgress),
    { onUploaded: reload },
  );
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold text-ink">File Upload</h2>
        <p className="mt-1 text-sm text-ink-secondary">Upload and review your academic and personal documents.</p>
      </div>
      <Card className="overflow-hidden p-4 sm:p-5">
        <div className="overflow-x-auto">
          <div className="min-w-[640px]">
            <div className={cn(ROW, "mb-1 bg-subtle text-[11px] font-semibold uppercase tracking-wide text-ink-secondary")}>
              <span>Document Type</span><span>Progress</span><span>Status</span><span>Action</span>
            </div>
            {docTypes.length ? docTypes.map((type) => {
              const doc = uploaded(type.id);
              const statusCode = String(typeof doc?.status === "object" ? doc.status?.code || doc.status?.label : doc?.status || "").toUpperCase();
              const verified = statusCode === "VERIFIED" || statusCode === "APPROVED";
              const sending = uploads.percentOf(type.id);
              const percentage = sending ?? (doc ? 100 : 0);
              return (
                <div key={type.id} className={cn(ROW, "text-xs transition-colors hover:bg-slate-50 sm:text-sm")}>
                  <span className="font-medium text-ink">{type.label}{type.isRequired ? " *" : ""}</span>
                  <span className="flex items-center gap-2">
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                      <span className={cn("block h-full rounded-full transition-all duration-500 ease-out", verified && sending === null ? "bg-emerald-500" : "bg-brand")} style={{ width: `${percentage}%` }} />
                    </span>
                    <span className="w-9 text-right tabular-nums">{percentage}%</span>
                  </span>
                  <span className="text-ink-secondary">
                    {sending !== null ? "Uploading" : doc ? (verified ? "Verified" : statusLabel(doc)) : "Pending"}
                  </span>
                  <span className="flex items-center gap-2">
                    <DocumentUploadButton
                      label={type.label}
                      replace={Boolean(doc)}
                      percent={sending}
                      done={uploads.isDone(type.id)}
                      disabled={uploads.busy}
                      onFile={(file) => void uploads.upload(type.id, file)}
                    />
                    {doc?.fileUrl && <DocumentPreviewButton label={type.label} onOpen={() => openBlob(doc.fileUrl!)} />}
                  </span>
                </div>
              );
            }) : <p className="p-4 text-sm text-ink-muted">Document types are not available.</p>}
            {docs.filter((doc) => !typeIdOf(doc) || !docTypes.some((type) => type.id === typeIdOf(doc))).map((doc) => (
              <div key={doc.id} className="flex items-center justify-between border-b border-borderline px-3 py-3 text-sm">
                <span>{doc.fileName || "Document"}</span>
                <span className="flex items-center gap-3">
                  {statusLabel(doc)}
                  {doc.fileUrl && <DocumentPreviewButton label={doc.fileName || "document"} onOpen={() => openBlob(doc.fileUrl!)} />}
                </span>
              </div>
            ))}
          </div>
        </div>
        <p className="px-3 pt-4 text-xs text-ink-muted">{DOCUMENT_UPLOAD_HINT} DOC and DOCX cannot be previewed in the portal.</p>
      </Card>
    </div>
  );
}

"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, Upload } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { DocumentBadge } from "@/features/documents/VerificationBadge";
import { studentsApi } from "@/lib/api";
import { openBlob, unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { StudentDocument, StudentPortalData } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

type DocumentType = { id: string; code?: string; label: string; isRequired?: boolean };
type FilePortalData = StudentPortalData & { documentTypes?: DocumentType[] };

const typeIdOf = (doc: StudentDocument) => (doc.docType && typeof doc.docType === "object" ? doc.docType.id : undefined);
/** The file that counts for a type, newest first. An admission letter from staff is not verified, so it never hides the student's own file. */
const currentOf = (docs: StudentDocument[], typeId: string) => {
  const files = docs.filter((doc) => typeIdOf(doc) === typeId && doc.kind !== "TRANSLATION");
  return files.find(({ verification }) => verification) ?? files[0];
};

function FileUpload() {
  const [portal, setPortal] = useState<FilePortalData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  // An update about a rejection opens this page for its document.
  const wanted = useSearchParams().get("document");
  const wantedRow = useRef<HTMLLIElement>(null);
  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<FilePortalData>(await studentsApi.portalMe());
      if (run.isCurrent()) setPortal(data);
    } catch {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load your documents");
    }
  }, [toast]);
  const reload = useLiveData(load);
  const loaded = Boolean(portal);
  useEffect(() => {
    if (loaded && wanted) wantedRow.current?.scrollIntoView({ block: "center" });
  }, [loaded, wanted]);

  const docs = portal?.documents ?? [], docTypes = portal?.documentTypes ?? [];
  const others = docs.filter((doc) => !docTypes.some(({ id }) => id === typeIdOf(doc)));
  const upload = async (typeId: string, file?: File) => {
    if (!file) return;
    setBusy(typeId);
    try {
      await studentsApi.uploadDocument(file, "UPLOAD", typeId);
      toast.success("Document uploaded", "It now goes to Verification 1.");
    } catch (error) {
      toast.error("Upload failed", error instanceof Error ? error.message : "Please try again.");
    } finally {
      await reload();
      setBusy(null);
    }
  };
  const preview = (doc: StudentDocument) =>
    void openBlob(doc.fileUrl!).catch((error) => toast.error("Could not open the file", error instanceof Error ? error.message : "Please try again."));

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold text-ink">File Upload</h2>
        <p className="mt-1 text-sm text-ink-secondary">Each document is checked twice, in Verification 1 and Verification 2. You can upload it again only if it is rejected.</p>
      </div>
      <Card className="overflow-hidden">
        {docTypes.length ? (
          <ul className="divide-y divide-borderline">
            {docTypes.map((type) => {
              const doc = currentOf(docs, type.id), rejected = Boolean(doc?.rejectedLevel);
              const canUpload = !doc?.verification || rejected, highlighted = wanted === type.id;
              return (
                <li key={type.id} ref={highlighted ? wantedRow : undefined} className={cn("flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5", highlighted && "bg-brand-soft/40")}>
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-sm font-medium text-ink">
                      {type.label}{type.isRequired && <span className="text-rose-600" aria-label="required"> *</span>}
                    </p>
                    {doc?.fileName && <p className="truncate text-xs text-ink-muted">{doc.fileName}</p>}
                    {rejected && (
                      <p role="alert" className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                        <span className="font-semibold">Rejected in Verification {doc!.rejectedLevel}.</span> Reason: {doc!.rejectReason || "Not recorded"}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {doc ? <DocumentBadge document={doc} /> : <span className="text-xs text-ink-muted">Not Uploaded</span>}
                    {doc?.fileUrl && <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline" onClick={() => preview(doc)}><Eye className="h-4 w-4" />Preview</button>}
                    {canUpload && (
                      <label className={cn("inline-flex cursor-pointer items-center gap-1 rounded-lg bg-brand px-3 py-2 text-xs font-medium text-white focus-within:ring-2 focus-within:ring-brand/40", busy && "opacity-60")}>
                        <Upload className="h-3.5 w-3.5" />
                        {busy === type.id ? "Uploading…" : rejected ? "Re-upload" : "Upload"}
                        <input
                          type="file"
                          className="sr-only"
                          aria-label={`${rejected ? "Re-upload" : "Upload"} ${type.label}`}
                          accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                          disabled={Boolean(busy)}
                          onChange={(event) => {
                            void upload(type.id, event.target.files?.[0]);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <p className="p-5 text-sm text-ink-muted">{loaded ? "Document types are not available." : "Loading your documents…"}</p>}
        {others.length > 0 && (
          <ul className="divide-y divide-borderline border-t border-borderline">
            {others.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm sm:px-5">
                <span>{doc.fileName || "Document"}</span>
                <span className="flex items-center gap-3">
                  <DocumentBadge document={doc} />
                  {doc.fileUrl && <button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => preview(doc)}>Preview</button>}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-borderline p-4 text-xs text-ink-muted sm:px-5">* Required. Maximum 200 KB. PDF, JPG, PNG, DOC, and DOCX supported. DOC and DOCX cannot be previewed in the portal.</p>
      </Card>
    </div>
  );
}

export default function FileUploadPage() {
  return (
    <Suspense>
      <FileUpload />
    </Suspense>
  );
}

"use client";

import React from "react";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { studentsApi } from "@/lib/api";
import { openBlob } from "@/lib/api-client";
import type { StudentDetail, StudentDocument } from "@/lib/types";
import { DOCUMENT_UPLOAD_HINT, DocumentPreviewButton, DocumentUploadButton, useDocumentUpload } from "./DocumentUploadButton";
import { DocumentsZipButton } from "./DocumentsZipButton";

const typeIdOf = (doc: StudentDocument) => (doc.docType && typeof doc.docType === "object" ? doc.docType.id : undefined);

/** The student portal's File Upload list, for the Organization Admin. */
export function StudentDocumentUploads({ student, types, canUpload, onUploaded }: {
  student: StudentDetail;
  types: NonNullable<StudentDetail["documentTypes"]>;
  canUpload: boolean;
  onUploaded: () => unknown;
}) {
  const uploads = useDocumentUpload(
    (typeId, file, onProgress) => studentsApi.uploadDocumentForStudent(student.id, file, typeId, onProgress),
    { successText: "The student can see it in the portal.", onUploaded },
  );
  // Newest first, so the first match is the current version.
  const documents = student.documents ?? [];
  const currentOf = (typeId: string) => documents.find((doc) => typeIdOf(doc) === typeId);
  const others = documents.filter((doc) => !types.some(({ id }) => id === typeIdOf(doc)));
  const uploadedCount = types.filter(({ id }) => currentOf(id)).length;

  const preview = (doc: StudentDocument, label: string) => (
    <DocumentPreviewButton label={label} onOpen={() => openBlob(`/api/organization/students/${student.id}/documents/${doc.id}/file`)} />
  );

  return (
    <>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">Documents ({uploadedCount} of {types.length} uploaded)</h3>
      <div className="divide-y divide-borderline rounded-xl border border-borderline">
        {types.map((type) => {
          const doc = currentOf(type.id);
          return (
            <div key={type.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">
                  {type.label}
                  {type.isRequired && <span className="ml-0.5 text-rose-500">*</span>}
                </p>
                {doc && <p className="truncate text-xs text-ink-muted">{doc.fileName} · Version {doc.version}</p>}
                {doc?.rejectReason && <p className="text-xs text-rose-600">Reason: {doc.rejectReason}</p>}
              </div>
              <div className="flex items-center gap-2.5">
                {doc ? <StatusBadge status={doc.status} /> : <Badge tone="amber">Not uploaded</Badge>}
                {doc && preview(doc, type.label)}
                {canUpload && (
                  <DocumentUploadButton
                    label={type.label}
                    replace={Boolean(doc)}
                    percent={uploads.percentOf(type.id)}
                    done={uploads.isDone(type.id)}
                    disabled={uploads.busy}
                    onFile={(file) => void uploads.upload(type.id, file)}
                  />
                )}
              </div>
            </div>
          );
        })}
        {!types.length && <p className="p-4 text-center text-xs text-ink-muted">No document types are set. Add them in Org Hub, Lookups.</p>}
      </div>
      {canUpload && <p className="text-xs text-ink-muted">{DOCUMENT_UPLOAD_HINT} The student sees the file in the portal.</p>}
      {others.length > 0 && (
        <div className="divide-y divide-borderline rounded-xl border border-borderline">
          {others.map((doc) => {
            const label = (typeof doc.docType === "object" && doc.docType?.label) || doc.fileName || "Document";
            return (
              <div key={doc.id} className="flex items-center justify-between gap-3 p-3">
                <span className="min-w-0 truncate text-sm text-ink">{label}</span>
                <span className="flex items-center gap-2.5"><StatusBadge status={doc.status} />{preview(doc, label)}</span>
              </div>
            );
          })}
        </div>
      )}
      <DocumentsZipButton
        studentId={student.id}
        studentName={student.fullName || student.name || "Student"}
        documents={[...types.flatMap(({ id }) => currentOf(id) ?? []), ...others]}
      />
    </>
  );
}

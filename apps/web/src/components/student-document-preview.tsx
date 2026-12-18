"use client";

import { useEffect, useState } from "react";
import { api } from "../lib/api";

type PreviewKind = "image" | "pdf" | "unsupported";
const previewKind = (fileName: string): PreviewKind => {
  const extension = fileName.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg" || extension === "png") return "image";
  if (extension === "pdf") return "pdf";
  return "unsupported";
};

export function StudentDocumentPreview({
  fileName,
  fileUrl,
  onClose,
}: {
  fileName: string;
  fileUrl: string;
  onClose: () => void;
}) {
  const kind = previewKind(fileName);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (kind === "unsupported") return;
    const controller = new AbortController();
    let createdUrl: string | null = null;
    void fetch(`${api}${fileUrl}`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Could not load this document preview.");
      const blob = await response.blob();
      if (blob.type !== "application/pdf" && blob.type !== "image/jpeg" && blob.type !== "image/png")
        throw new Error("This document type cannot be previewed in the app.");
      createdUrl = URL.createObjectURL(blob);
      setObjectUrl(createdUrl);
    }).catch((cause: unknown) => {
      if (cause instanceof Error && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Could not load this document preview.");
    });
    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [fileUrl, kind]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-xl" role="dialog" aria-modal="true" aria-label={`Preview ${fileName}`}>
        <header className="flex items-center justify-between gap-4 border-b p-4">
          <h2 className="truncate font-semibold">{fileName}</h2>
          <button type="button" onClick={onClose} className="rounded border px-3 py-1.5 text-sm">Close</button>
        </header>
        <div className="flex min-h-64 flex-1 items-center justify-center overflow-auto bg-slate-100 p-4">
          {kind === "unsupported" ? (
            <p role="status" className="text-center text-sm text-slate-700">This document cannot be previewed in the app. DOC and DOCX files are not supported for preview.</p>
          ) : error ? (
            <p role="alert" className="text-center text-sm text-rose-700">{error}</p>
          ) : !objectUrl ? (
            <p role="status" className="text-sm text-slate-600">Loading preview…</p>
          ) : kind === "image" ? (
            <img src={objectUrl} alt={`Preview of ${fileName}`} className="max-h-[75vh] max-w-full object-contain" onError={() => setError("Could not display this image preview.")} />
          ) : (
            <iframe title={`Preview of ${fileName}`} src={objectUrl} className="h-[75vh] w-full bg-white" />
          )}
        </div>
      </section>
    </div>
  );
}

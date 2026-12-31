"use client";

import React, { useState } from "react";
import { Download, FileArchive, Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/ToastProvider";
import { apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { StudentDocument } from "@/lib/types";
import { createZip } from "@/lib/zip";

const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
const PARALLEL_FILES = 3;

const labelOf = (doc: StudentDocument) => (typeof doc.docType === "object" && doc.docType?.label) || "Document";
const safeName = (value: string) => value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim() || "Document";
const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** One button: the first click builds the ZIP and shows the progress, the next click downloads it. */
export function DocumentsZipButton({ studentId, studentName, documents }: {
  studentId: string;
  studentName: string;
  documents: StudentDocument[];
}) {
  const toast = useToast();
  const [done, setDone] = useState<number | null>(null);
  const [zip, setZip] = useState<{ key: string; blob: Blob } | null>(null);
  // A new upload changes the key, so an older ZIP is never downloaded.
  const key = documents.map(({ id }) => id).join();
  const ready = zip?.key === key ? zip.blob : null;
  const working = done !== null;
  const percent = working ? Math.round((done / documents.length) * 100) : 0;

  const generate = async () => {
    setDone(0);
    const files: Array<{ label: string; extension: string; data: ArrayBuffer } | null> = documents.map(() => null);
    const failed: string[] = [];
    let next = 0;
    const worker = async () => {
      while (next < documents.length) {
        const index = next++;
        const doc = documents[index]!;
        try {
          const response = await apiRequest<Response>(`/api/organization/students/${studentId}/documents/${doc.id}/file?download=1`, { rawResponse: true });
          const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
          files[index] = { label: safeName(labelOf(doc)), extension: EXTENSIONS[type] ?? "bin", data: await response.arrayBuffer() };
        } catch {
          failed.push(labelOf(doc));
        }
        setDone((count) => (count ?? 0) + 1);
      }
    };
    try {
      await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
      const used = new Map<string, number>();
      const entries = files.flatMap((file) => {
        if (!file) return [];
        const count = (used.get(file.label) ?? 0) + 1;
        used.set(file.label, count);
        return [{ name: `${file.label}${count > 1 ? ` (${count})` : ""}.${file.extension}`, data: file.data }];
      });
      if (!entries.length) {
        toast.error("ZIP not created", "The files could not be opened. Please try again.");
        return;
      }
      setZip({ key, blob: createZip(entries) });
      if (failed.length) toast.error("Some files are missing from the ZIP", `Could not open: ${failed.join(", ")}.`);
    } catch {
      toast.error("ZIP not created", "Please try again.");
    } finally {
      setDone(null);
    }
  };

  const download = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName(studentName)} - Documents.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <button
      type="button"
      disabled={working || !documents.length}
      onClick={() => (ready ? download(ready) : void generate())}
      className={cn(
        "relative flex h-11 w-full items-center justify-center overflow-hidden rounded-xl text-sm font-semibold text-white shadow-sm transition-colors duration-300 focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:cursor-not-allowed",
        ready ? "bg-emerald-700 hover:bg-emerald-800 focus:ring-emerald-600/40" : "bg-brand hover:bg-brand-hover focus:ring-brand/40",
        !documents.length && "opacity-50",
      )}
    >
      {working && (
        <span aria-hidden className="absolute inset-y-0 left-0 bg-black/25 transition-[width] duration-300 ease-out" style={{ width: `${percent}%` }} />
      )}
      <span className="relative flex items-center gap-2 tabular-nums" aria-live="polite">
        {working ? (
          <><Loader2 className="h-4 w-4 animate-spin" /> Generating ZIP… {percent}%</>
        ) : ready ? (
          <><Download className="h-4 w-4" /> Download ZIP ({sizeLabel(ready.size)})</>
        ) : documents.length ? (
          <><FileArchive className="h-4 w-4" /> Generate ZIP ({documents.length} {documents.length === 1 ? "file" : "files"})</>
        ) : (
          <><FileArchive className="h-4 w-4" /> No documents to download</>
        )}
      </span>
    </button>
  );
}

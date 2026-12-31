"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Eye, Loader2, RefreshCw, Upload } from "lucide-react";
import { useToast } from "@/components/ui/ToastProvider";
import { cn } from "@/lib/cn";

const MAX_BYTES = 10 * 1024 * 1024;

export const DOCUMENT_UPLOAD_HINT = "PDF, JPG, PNG, DOC or DOCX, up to 10 MB. Large photos and scans are made smaller when they are saved.";

/** One upload at a time, with the progress of the file and a short success state. */
export function useDocumentUpload(
  send: (typeId: string, file: File, onProgress: (percent: number) => void) => Promise<unknown>,
  { successText, onUploaded }: { successText?: string; onUploaded: () => unknown },
) {
  const toast = useToast();
  const [active, setActive] = useState<{ typeId: string; percent: number } | null>(null);
  const [doneId, setDoneId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const upload = async (typeId: string, file?: File) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("File is too large", "Please reduce the file to 10 MB or less and upload it again.");
      return;
    }
    setDoneId(null);
    setActive({ typeId, percent: 0 });
    try {
      await send(typeId, file, (percent) => setActive({ typeId, percent }));
      toast.success("Document uploaded", successText);
      setDoneId(typeId);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setDoneId(null), 2000);
      await onUploaded();
    } catch (error) {
      toast.error("Upload failed", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setActive(null);
    }
  };
  return {
    upload,
    busy: active !== null,
    percentOf: (typeId: string) => (active?.typeId === typeId && doneId !== typeId ? active.percent : null),
    isDone: (typeId: string) => doneId === typeId,
  };
}

/** Upload or Replace. While a file is sent, the button itself fills up. */
export function DocumentUploadButton({ label, replace, percent, done, disabled, onFile }: {
  label: string;
  replace: boolean;
  /** Null when this document is not being uploaded. */
  percent: number | null;
  done: boolean;
  disabled: boolean;
  onFile: (file?: File) => void;
}) {
  const working = percent !== null;
  return (
    <label
      className={cn(
        "group relative inline-flex h-9 w-[7.5rem] shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg text-xs font-semibold transition-all duration-200 focus-within:ring-2 focus-within:ring-brand/40 focus-within:ring-offset-1 active:scale-95 motion-reduce:transform-none",
        done
          ? "bg-emerald-700 text-white"
          : replace && !working
            ? "border border-borderline bg-white text-ink hover:border-brand/40 hover:bg-brand-soft hover:text-brand"
            : "bg-brand text-white shadow-sm hover:bg-brand-hover hover:shadow-md",
        (disabled || working) && "pointer-events-none",
        disabled && !working && !done && "opacity-50",
      )}
    >
      {working && (
        <span aria-hidden className="absolute inset-y-0 left-0 bg-black/25 transition-[width] duration-300 ease-out" style={{ width: `${percent}%` }} />
      )}
      <span className="relative flex items-center gap-1.5 tabular-nums" aria-live="polite">
        {done ? (
          <><Check className="h-4 w-4 animate-pop motion-reduce:animate-none" /> Uploaded</>
        ) : working ? (
          <><Loader2 className="h-3.5 w-3.5 animate-spin" /> {percent < 100 ? `${percent}%` : "Saving…"}</>
        ) : replace ? (
          <><RefreshCw className="h-3.5 w-3.5 transition-transform duration-500 group-hover:rotate-180 motion-reduce:transform-none" /> Replace</>
        ) : (
          <><Upload className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 motion-reduce:transform-none" /> Upload</>
        )}
      </span>
      <input
        type="file"
        className="sr-only"
        aria-label={`${replace ? "Replace" : "Upload"} ${label}`}
        accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
        disabled={disabled || working}
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </label>
  );
}

export function DocumentPreviewButton({ label, onOpen }: { label: string; onOpen: () => Promise<unknown> }) {
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try {
      await onOpen();
    } catch (error) {
      toast.error("Preview failed", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setOpening(false);
    }
  };
  return (
    <button
      type="button"
      title="Preview"
      aria-label={`Preview ${label}`}
      disabled={opening}
      onClick={() => void open()}
      className="group inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-borderline bg-white text-ink-secondary transition-all duration-200 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 focus:outline-none focus:ring-2 focus:ring-brand/25 active:scale-95 motion-reduce:transform-none"
    >
      {opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4 transition-transform duration-200 group-hover:scale-110 motion-reduce:transform-none" />}
    </button>
  );
}

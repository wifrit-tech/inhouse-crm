"use client";

import { useEffect, useState } from "react";
import { ExternalLink, ZoomIn, ZoomOut } from "lucide-react";
import { apiBlob } from "@/lib/api-client";

const ZOOM_STEP = 0.5;
const MAX_ZOOM = 4;
const toolButton = "rounded-lg border border-borderline bg-white p-1.5 text-ink-secondary hover:bg-subtle disabled:opacity-40";

/** Shows the whole proof first. PDFs use the browser's own viewer, which has its own zoom. */
export function ProofViewer({ paymentId }: { paymentId: string }) {
  const [proof, setProof] = useState<{ url: string; isImage: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let closed = false;
    let objectUrl: string | null = null;
    apiBlob(`/api/organization/payments/${paymentId}/proof`).then(
      ({ url, contentType }) => {
        if (closed) return URL.revokeObjectURL(url);
        objectUrl = url;
        setProof({ url, isImage: contentType.startsWith("image/") });
      },
      () => { if (!closed) setFailed(true); },
    );
    return () => {
      closed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [paymentId]);

  if (!proof)
    return (
      <div className="flex h-[55vh] items-center justify-center rounded-lg border border-dashed border-borderline bg-white px-4 text-center text-xs text-ink-muted">
        {failed ? "The receipt could not be opened. Close this window and try again." : "Loading receipt…"}
      </div>
    );

  return (
    <div>
      <div className="h-[55vh] overflow-auto rounded-lg border border-borderline bg-white">
        {proof.isImage ? (
          <div style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={proof.url} alt="Payment proof" className="h-full w-full object-contain" />
          </div>
        ) : (
          <iframe src={`${proof.url}#view=Fit`} title="Payment proof" className="h-full w-full" />
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        {proof.isImage ? (
          <div className="flex items-center gap-2 text-xs text-ink-secondary">
            <button type="button" className={toolButton} aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((value) => value - ZOOM_STEP)}><ZoomOut className="h-4 w-4" /></button>
            <button type="button" className="w-12 text-center" aria-label="Fit to screen" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button type="button" className={toolButton} aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom((value) => value + ZOOM_STEP)}><ZoomIn className="h-4 w-4" /></button>
          </div>
        ) : <span />}
        <a href={proof.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline">
          Open in new tab <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </div>
  );
}

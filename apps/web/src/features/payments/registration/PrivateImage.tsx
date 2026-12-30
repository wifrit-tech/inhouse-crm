"use client";

import { useEffect, useState } from "react";
import { apiBlob } from "@/lib/api-client";

/** An image that only a signed-in person may open, such as a QR code. */
export function PrivateImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let closed = false, objectUrl: string | null = null;
    setFailed(false);
    apiBlob(path).then(
      ({ url: next }) => {
        if (closed) return URL.revokeObjectURL(next);
        objectUrl = next;
        setUrl(next);
      },
      () => { if (!closed) setFailed(true); },
    );
    return () => {
      closed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);
  if (failed) return <p className="text-xs text-rose-600">The image could not be loaded. Refresh the page.</p>;
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={alt} className={className} /> : <p className="text-xs text-ink-muted">Loading image…</p>;
}

"use client";

import React, { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { apiBlob } from "@/lib/api-client";
import { consultancyApi } from "./types";

/** The photo is private, so it is fetched with the session instead of a plain image address. */
export function StudentPhoto({ studentId, hasPhoto }: { studentId: string; hasPhoto: boolean }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!hasPhoto) return;
    let current = true, loaded = "";
    apiBlob(consultancyApi.photoPath(studentId)).then((photo) => {
      loaded = photo.url;
      if (current) setUrl(loaded);
      else URL.revokeObjectURL(loaded);
    }).catch(() => undefined);
    return () => {
      current = false;
      if (loaded) URL.revokeObjectURL(loaded);
    };
  }, [hasPhoto, studentId]);
  return (
    <div className="mx-auto flex h-28 w-24 items-center justify-center overflow-hidden rounded-lg border border-borderline bg-subtle">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt="Student" className="h-full w-full object-cover" /> : <UserRound className="h-10 w-10 text-ink-muted" aria-label="No photo" />}
    </div>
  );
}

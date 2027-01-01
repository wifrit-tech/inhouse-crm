"use client";

import Link from "next/link";
import { Eye } from "lucide-react";

const TEXT = {
  loading: "Loading the draft…",
  draft: "This is the draft. Only people who manage layouts can see it.",
  none: "This page has no draft. You see the current columns.",
  failed: "The draft could not be loaded. You see the current columns.",
};

/** Above a list that was opened with Preview. The link loads the page again, so it also leaves the preview. */
export function PreviewBar({ state }: { state: keyof typeof TEXT }) {
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-card border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
      <span className="inline-flex items-center gap-2"><Eye className="h-4 w-4 shrink-0" /><span><strong className="font-semibold">Preview.</strong> {TEXT[state]}</span></span>
      <Link href="/settings/layouts" className="font-medium underline">Back to Layouts</Link>
    </div>
  );
}

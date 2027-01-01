"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { arrangeColumns, type LayoutPageKey } from "@crm/shared/layouts";
import { useAuth } from "@/components/AuthProvider";
import type { Column } from "@/components/ui/DataTable";
import { answerText, type CustomFieldAnswer } from "@/features/custom-fields/types";
import { layoutsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { canUseForAll } from "@/lib/nav-access";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { PreviewBar } from "./PreviewBar";
import type { ManagedLayout } from "./types";

const NO_QUERY: { layout?: string } = {}, DRAFT_QUERY: { layout?: string } = { layout: "draft" };

/**
 * The columns of a list page. `published` is the layout that came with the list, if there is one. Without it, or when it
 * cannot be read, `arrange` returns the columns as they are. `?layout=draft` in the address shows the draft to people who
 * manage layouts.
 */
export function useLayout(page: LayoutPageKey, published: unknown) {
  const auth = useAuth();
  const [isAsked, setIsAsked] = useState(false);
  const [draft, setDraft] = useState<ManagedLayout | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => setIsAsked(new URLSearchParams(window.location.search).get("layout") === "draft"), []);
  const isPreview = isAsked && (canUseForAll(auth, "layouts:edit") || canUseForAll(auth, "layouts:publish"));

  const load = useCallback(async (run: LiveRun) => {
    try {
      const layouts = unwrapData<ManagedLayout[]>(await layoutsApi.list());
      if (!run.isCurrent()) return;
      setDraft(layouts.find(({ key }) => key === page) ?? null);
      setFailed(false);
    } catch {
      if (run.isCurrent()) setFailed(true);
    }
  }, [page]);
  useLiveData(load, isPreview);

  const layout = (isPreview && draft?.draftLayout) || published;
  const arrange = useCallback(<C extends Column<any>>(columns: C[]): C[] =>
    arrangeColumns(page, columns, layout, (field) => ({
      key: `field:${field.id}`,
      header: field.label,
      render: (row: { customValues?: Record<string, string> }) => (
        <span className="block max-w-64 break-words">{answerText({ ...field, value: row.customValues?.[field.id] ?? null } as CustomFieldAnswer) || "—"}</span>
      ),
    }) as unknown as C), [layout, page]);

  return {
    arrange,
    /** For the lists that can show custom fields: asks for the values of the draft. */
    query: isPreview ? DRAFT_QUERY : NO_QUERY,
    bar: useMemo(() => isPreview && <PreviewBar state={draft ? (draft.draftLayout ? "draft" : "none") : failed ? "failed" : "loading"} />, [draft, failed, isPreview]),
  };
}

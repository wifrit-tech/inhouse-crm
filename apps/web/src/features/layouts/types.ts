import type { LayoutPageKey, ListLayout, SavedColumn } from "@crm/shared/layouts";

export type { LayoutPageKey, SavedColumn };

export interface ManagedColumn extends SavedColumn {
  label: string;
  /** Always shown, but it can be moved. */
  isFixed: boolean;
  isCustom: boolean;
  /** Added to the CRM after this layout was saved. */
  isNew: boolean;
}

/** One list page in Settings > Layouts. */
export interface ManagedLayout {
  key: LayoutPageKey;
  label: string;
  path: string;
  hasNumbers: boolean;
  hasExport: boolean;
  hasCustomFields: boolean;
  /** Sent back with each change, so it never overwrites somebody else's. */
  version: number;
  hasDraft: boolean;
  isPublished: boolean;
  publishedAt: string | null;
  publishedBy: string | null;
  /** The draft, or else what everybody sees now. */
  columns: ManagedColumn[];
  draftLayout: ListLayout | null;
}

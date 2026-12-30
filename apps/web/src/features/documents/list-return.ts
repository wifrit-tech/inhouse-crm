import type { DocumentProgressStatus } from "@crm/shared/document-steps";
import type { BatchListStart } from "@/features/batches/hooks";

/** What the user had chosen on a list when they opened File Verify. */
export interface ListView extends BatchListStart {
  status: DocumentProgressStatus | "";
  hidden: string[];
}

// Kept in memory only, because a search can hold a name or a phone number. A page refresh forgets it.
let saved: { path: string; userId: string; view: ListView } | null = null;

export const rememberList = (path: string, userId: string, view: ListView) => {
  saved = { path, userId, view };
};
export const rememberedList = (path: string, userId: string | undefined) => (saved?.path === path && saved.userId === userId ? saved.view : undefined);
/** True when the page before File Verify is the list it was opened from. */
export const cameFromList = () => saved !== null;
export const forgetList = () => {
  saved = null;
};

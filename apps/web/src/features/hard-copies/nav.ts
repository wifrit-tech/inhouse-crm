import { FolderCheck } from "lucide-react";
import type { useAuth } from "@/components/AuthProvider";
import { canUseHardCopies } from "@/lib/nav-access";

/** The Admission portal has its own address for the same page. */
export type HardCopiesPath = "/hard-copies" | "/admission-portal/hard-copies";

/** The Hard Copy link of the portals, or none without the permissions. The staff sidebar has its own. */
export const hardCopyLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">, href: HardCopiesPath) =>
  canUseHardCopies(auth) ? [{ label: "Hard Copy", href, icon: FolderCheck }] : [];

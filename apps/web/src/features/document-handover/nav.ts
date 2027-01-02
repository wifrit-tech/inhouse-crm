import { PackageCheck } from "lucide-react";
import type { useAuth } from "@/components/AuthProvider";
import { canUseHandovers } from "@/lib/nav-access";

/** The Document Handover link of the portals, or none without the permissions. The staff sidebar has its own. */
export const handoverLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">, href: "/document-handover" | "/admission-portal/document-handover") =>
  canUseHandovers(auth) ? [{ label: "Document Handover", href, icon: PackageCheck }] : [];

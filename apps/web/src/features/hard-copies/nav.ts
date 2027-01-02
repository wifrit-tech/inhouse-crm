import { BarChart3, FileClock, FolderCheck, History, PackageCheck } from "lucide-react";
import type { useAuth } from "@/components/AuthProvider";
import { canUseHandovers, canUseHardCopies } from "@/lib/nav-access";

/** The Admission portal has its own addresses for the same pages. */
export type PaperPortal = "" | "/admission-portal";
export const paperPortal = (pathname: string): PaperPortal => (pathname.startsWith("/admission-portal/") ? "/admission-portal" : "");

/** The heading of these links in every sidebar. */
export const PAPERS = "Documents Hard Copy";
const HARD_COPY = "Hard Copy", HANDOVER = "Document Handover";
/** `title` is for places without the headings, where "Report" alone would say too little. */
const PAGES = [
  { section: HARD_COPY, label: "Not Received", title: "Hard Copy Not Received", path: "/hard-copies/not-received", icon: FileClock },
  { section: HARD_COPY, label: "Received", title: "Hard Copy Received", path: "/hard-copies/received", icon: FolderCheck },
  { section: HARD_COPY, label: "Report", title: "Hard Copy Report", path: "/hard-copies/report", icon: BarChart3 },
  { section: HANDOVER, label: "Give Documents", title: "Give Documents", path: "/document-handover/give", icon: PackageCheck },
  { section: HANDOVER, label: "Handover History", title: "Handover History", path: "/document-handover/history", icon: History },
];

/** The links to Hard Copy and Document Handover this person may open. Each of the two has its own permissions. */
export const paperLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">, portal: PaperPortal) =>
  PAGES.filter(({ section }) => (section === HARD_COPY ? canUseHardCopies(auth) : canUseHandovers(auth)))
    .map(({ path, ...link }) => ({ ...link, href: portal + path }));

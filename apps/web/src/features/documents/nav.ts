import { BarChart3, FileCheck2, PieChart, Users } from "lucide-react";
import { DOCUMENT_STEPS } from "@crm/shared/document-steps";
import type { useAuth } from "@/components/AuthProvider";
import { canUseDocuments } from "@/lib/nav-access";

const PORTAL = "/admission-portal";
export type DocumentsBase = "/documents" | "/admission-portal/documents";
/** The Admission portal has its own addresses for the same pages. */
export const documentsBase = (pathname: string): DocumentsBase => (pathname.startsWith(`${PORTAL}/`) ? `${PORTAL}/documents` : "/documents");

const PAGES = [
  ...DOCUMENT_STEPS.map(({ id, label }) => ({ label: `Verifying ${label}`, path: `steps/${id}`, icon: FileCheck2 })),
  { label: "All Student List", path: "students", icon: Users },
  { label: "Reports (Step Wise)", path: "reports/steps", icon: BarChart3 },
  { label: "Reports (Documents Wise)", path: "reports/documents", icon: PieChart },
];

/** The Documents links, or none without the permission. */
export const documentLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">, base: DocumentsBase) =>
  canUseDocuments(auth) ? PAGES.map(({ label, path, icon }) => ({ label, href: `${base}/${path}`, icon, section: "Verifying Document (Soft Copy)" })) : [];

import { BarChart3, FileCheck2, PieChart, Users } from "lucide-react";
import { VERIFICATION_LEVELS } from "@crm/shared/document-steps";
import type { useAuth } from "@/components/AuthProvider";
import { canUseDocuments } from "@/lib/nav-access";

const PORTAL = "/admission-portal";
export type DocumentsBase = "/documents" | "/admission-portal/documents";
/** The Admission portal has its own addresses for the same pages. */
export const documentsBase = (pathname: string): DocumentsBase => (pathname.startsWith(`${PORTAL}/`) ? `${PORTAL}/documents` : "/documents");

const READ = "documents:read";
const PAGES = [
  ...VERIFICATION_LEVELS.map((level) => ({ label: `Document Verification ${level}`, path: `verification/${level}`, icon: FileCheck2, permission: `documents:verify-${level}` })),
  ...VERIFICATION_LEVELS.map((level) => ({ label: `Verification ${level} Report`, path: `reports/verification/${level}`, icon: BarChart3, permission: READ })),
  { label: "Document-wise Report", path: "reports/documents", icon: PieChart, permission: READ },
  { label: "Student-wise Report", path: "reports/students", icon: Users, permission: READ },
];

/** The Documents links this person may open. Each verification has its own permission. */
export const documentLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">, base: DocumentsBase) =>
  PAGES.filter(({ permission }) => canUseDocuments(auth, permission)).map(({ label, path, icon }) => ({ label, href: `${base}/${path}`, icon, section: "Verifying Document (Soft Copy)" }));

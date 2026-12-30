import { ClipboardList, ClipboardPlus } from "lucide-react";
import type { useAuth } from "@/components/AuthProvider";
import { canUseAdmissionCell } from "@/lib/nav-access";

/** The Admission portal has its own addresses for the same pages. */
export type AdmissionCellBase = "/admission-cell" | "/admission-portal/admission-cell";

export const ADMISSION_CELL = "Admission Cell";
const PAGES = [
  { label: "1st College Apply", path: "first", icon: ClipboardList },
  { label: "2nd College Apply (Optional)", path: "second", icon: ClipboardPlus },
];

/** The Admission Cell links, or none without the permission. */
export const admissionCellLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">, base: AdmissionCellBase) =>
  canUseAdmissionCell(auth) ? PAGES.map(({ label, path, icon }) => ({ label, href: `${base}/${path}`, icon, section: ADMISSION_CELL })) : [];

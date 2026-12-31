import { CalendarClock, ClipboardCheck, ClipboardList, LayoutGrid, ListChecks } from "lucide-react";
import type { useAuth } from "@/components/AuthProvider";
import { canUseBatches, isOrgAdmin } from "@/lib/nav-access";

const PAGES = [
  { label: "Batch Dashboard", path: "dashboard", icon: LayoutGrid },
  { label: "Batch Apply", path: "apply", icon: ClipboardList, permission: "batches:apply" },
  { label: "Batch Assign List", path: "assigned", icon: ListChecks },
  { label: "Batch Final List", path: "final", icon: ClipboardCheck },
  { label: "Exam Batch", path: "exams", icon: CalendarClock, adminOnly: true },
];

/** The Batch links this person may open. The Admission portal has its own addresses for the same pages. */
export const batchLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">, base: "/batches" | "/admission-portal/batches") =>
  PAGES.filter(({ permission, adminOnly }) => (!adminOnly || isOrgAdmin(auth.session)) && canUseBatches(auth, ...(permission ? [permission] : [])))
    .map(({ label, path, icon }) => ({ label, href: `${base}/${path}`, icon }));

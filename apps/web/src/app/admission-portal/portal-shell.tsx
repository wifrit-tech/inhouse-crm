"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect } from "react";
import { FileText, GraduationCap, LayoutDashboard, LogOut, Shield, Users } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { ADMISSION_CELL, admissionCellLinks } from "@/features/admission-cell/nav";
import { batchLinks } from "@/features/batches/nav";
import { handoverLinks } from "@/features/document-handover/nav";
import { documentLinks } from "@/features/documents/nav";
import { hardCopyLinks } from "@/features/hard-copies/nav";
import { cn } from "@/lib/cn";

const portalItems = [
  { label: "Dashboard", href: "/admission-portal", icon: LayoutDashboard },
  { label: "Applications", href: "/admission-portal/applications", icon: FileText },
  { label: "Agent Students", href: "/admission-portal/agent-students", icon: Users },
  { label: "Security", href: "/settings/security", icon: Shield },
];

export function AdmissionPortalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, loading, logout } = useAuth();
  const isAdmission = session?.user.role.toUpperCase() === "ADMISSION";
  // The CRM, Admission Cell, Batch and Documents links appear only when an Organization Admin has allowed them.
  const crmItems = [...hardCopyLinks({ session }, "/admission-portal/hard-copies"), ...handoverLinks({ session }, "/admission-portal/document-handover")];
  const cellItems = admissionCellLinks({ session }, "/admission-portal/admission-cell");
  const batchItems = batchLinks({ session }, "/admission-portal/batches");
  const documentItems = documentLinks({ session }, "/admission-portal/documents");
  const items = [...portalItems.slice(0, -1), ...crmItems, ...cellItems, ...batchItems, ...documentItems, ...portalItems.slice(-1)];
  const title = items.find(({ href }) => href !== "/admission-portal" && pathname.startsWith(href))?.label ?? "Dashboard";

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace("/login");
    else if (!isAdmission) router.replace("/");
  }, [isAdmission, loading, router, session]);

  if (loading || !session || !isAdmission) return <div className="min-h-screen bg-canvas" />;

  return (
    <div className="min-h-screen bg-canvas lg:flex">
      <aside className="flex w-full shrink-0 flex-col border-b border-borderline bg-white lg:sticky lg:top-0 lg:h-screen lg:w-[248px] lg:border-b-0 lg:border-r">
        <div className="flex h-[76px] items-center gap-3 border-b border-borderline px-5">
          <GraduationCap className="h-7 w-7 text-brand" />
          <span className="text-lg font-semibold tracking-tight text-ink">EduFlow CRM</span>
        </div>
        <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col lg:gap-1 lg:overflow-visible lg:py-6">
          {items.map(({ label, href, icon: Icon }) => {
            const active = href === "/admission-portal" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
            return <Fragment key={href}>
              {href === crmItems[0]?.href && <p className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-muted lg:block">CRM</p>}
              {href === cellItems[0]?.href && <p className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-muted lg:block">{ADMISSION_CELL}</p>}
              {href === batchItems[0]?.href && <p className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-muted lg:block">Batch</p>}
              {href === documentItems[0]?.href && <p className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-muted lg:block">Documents</p>}
              <Link href={href} className={cn("flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors", active ? "bg-brand-soft text-brand" : "text-ink-secondary hover:bg-subtle hover:text-ink")}>
              <Icon className="h-4 w-4" /><span>{label}</span>
            </Link></Fragment>;
          })}
        </nav>
        <button onClick={logout} className="flex shrink-0 items-center gap-3 border-t border-borderline px-5 py-4 text-sm text-ink-secondary hover:text-ink"><LogOut className="h-4 w-4" />Log Out</button>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-borderline bg-white px-5 sm:px-8">
          <h1 className="text-xl font-semibold text-ink">{title}</h1>
          <div className="flex items-center gap-3 text-sm text-ink-secondary"><NotificationBell /><span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 font-semibold text-ink">{(session.user.name || "A").slice(0, 1).toUpperCase()}</span><span className="hidden sm:block">{session.user.name || "Admission Staff"}</span></div>
        </header>
        <div className="mx-auto w-full max-w-[1480px] p-5 sm:p-8">{children}</div>
      </main>
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect } from "react";
import { FileText, GraduationCap, LayoutDashboard, LogOut, Shield, Users } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { ADMISSION_CELL, admissionCellLinks } from "@/features/admission-cell/nav";
import { batchLinks } from "@/features/batches/nav";
import { documentLinks } from "@/features/documents/nav";
import { PAPERS, paperLinks } from "@/features/hard-copies/nav";
import { cn } from "@/lib/cn";

interface PortalLink { label: string; href: string; icon: typeof Users; section?: string; title?: string }

const portalItems: PortalLink[] = [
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
  // These groups appear only when an Organization Admin has allowed them.
  const groups: Array<{ heading?: string; links: PortalLink[] }> = [
    { links: portalItems.slice(0, -1) },
    { heading: ADMISSION_CELL, links: admissionCellLinks({ session }, "/admission-portal/admission-cell") },
    { heading: "Batch", links: batchLinks({ session }, "/admission-portal/batches") },
    { heading: "Documents", links: documentLinks({ session }, "/admission-portal/documents") },
    { heading: PAPERS, links: paperLinks({ session }, "/admission-portal") },
    { links: portalItems.slice(-1) },
  ];
  const open = groups.flatMap(({ links }) => links).find(({ href }) => href !== "/admission-portal" && pathname.startsWith(href));
  const title = open?.title ?? open?.label ?? "Dashboard";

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
        <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col lg:gap-1 lg:overflow-y-auto lg:overflow-x-hidden lg:py-6">
          {groups.flatMap(({ heading, links }) => links.map(({ label, title: fullLabel, href, icon: Icon, section }, index) => {
            const active = href === "/admission-portal" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
            return <Fragment key={href}>
              {heading && index === 0 && <p className="hidden px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-muted lg:block">{heading}</p>}
              {section && section !== heading && section !== links[index - 1]?.section && <p className="hidden px-3 pb-1 pt-1.5 text-xs font-medium text-ink-secondary lg:block">{section}</p>}
              <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors", active ? "bg-brand-soft text-brand" : "text-ink-secondary hover:bg-subtle hover:text-ink")}>
              <Icon className="h-4 w-4 shrink-0" />
              {/* A phone has no headings, so the link names its page in full there. */}
              {fullLabel ? <><span className="lg:hidden">{fullLabel}</span><span className="hidden lg:inline">{label}</span></> : <span>{label}</span>}
            </Link></Fragment>;
          }))}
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

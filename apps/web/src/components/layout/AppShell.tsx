"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  CalendarClock,
  CopyX,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  Handshake,
  Languages,
  MailOpen,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Send,
  Settings,
  Shield,
  Sparkles,
  UserCheck,
  Users,
  Webhook,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useAuth } from "@/components/AuthProvider";
import { admissionCellLinks } from "@/features/admission-cell/nav";
import { batchLinks } from "@/features/batches/nav";
import { consultancyLinks } from "@/features/consultancy/nav";
import { documentLinks } from "@/features/documents/nav";
import { canOpenPath } from "@/lib/nav-access";
import { Badge } from "@/components/ui/Badge";
import { NotificationBell } from "@/components/layout/NotificationBell";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  /** Links of a group with the same section stand together under its name. */
  section?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { label: "Dashboard", href: "/", icon: <LayoutDashboard className="h-4 w-4" /> },
    ],
  },
  {
    title: "CRM",
    items: [
      { label: "Leads", href: "/leads", icon: <Users className="h-4 w-4" /> },
      { label: "Lead Report", href: "/leads/report", icon: <BarChart3 className="h-4 w-4" /> },
      { label: "Clash Leads", href: "/clash-leads", icon: <CopyX className="h-4 w-4" /> },
      { label: "Follow-ups", href: "/follow-ups", icon: <CalendarClock className="h-4 w-4" /> },
      { label: "CSV Import", href: "/leads/import", icon: <FileSpreadsheet className="h-4 w-4" /> },
    ],
  },
  {
    title: "Admissions",
    items: [
      {
        label: "Overview",
        href: "/admissions",
        icon: <GraduationCap className="h-4 w-4" />,
      },
      {
        label: "Applications",
        href: "/admissions/applications",
        icon: <Sparkles className="h-4 w-4" />,
      },
    ],
  },
  {
    title: "Agents",
    items: [
      {
        label: "Agents Directory",
        href: "/agents",
        icon: <Handshake className="h-4 w-4" />,
      },
      {
        label: "Agent Students",
        href: "/agents/students",
        icon: <UserCheck className="h-4 w-4" />,
      },
    ],
  },
  {
    title: "Students & Finance",
    items: [
      { label: "Students", href: "/students", icon: <GraduationCap className="h-4 w-4" /> },
      { label: "Student Portal", href: "/student-portal", icon: <UserCheck className="h-4 w-4" /> },
      { label: "Payments", href: "/payments", icon: <CreditCard className="h-4 w-4" /> },
    ],
  },
  {
    title: "Document Translation",
    items: [
      { label: "Overview", href: "/translations/overview", icon: <Languages className="h-4 w-4" /> },
      { label: "Send to Translation", href: "/translations/send", icon: <Send className="h-4 w-4" /> },
    ],
  },
  {
    title: "Invitation",
    items: [
      { label: "Overview", href: "/invitations/overview", icon: <MailOpen className="h-4 w-4" /> },
      { label: "Apply for Invitation", href: "/invitations/apply", icon: <Send className="h-4 w-4" /> },
    ],
  },
  {
    title: "Organization",
    items: [
      { label: "Colleges", href: "/colleges", icon: <Landmark className="h-4 w-4" /> },
      { label: "Org Hub & Roles", href: "/organization", icon: <Building2 className="h-4 w-4" /> },
      { label: "Integrations", href: "/integrations", icon: <Webhook className="h-4 w-4" /> },
      { label: "Security & MFA", href: "/settings/security", icon: <Shield className="h-4 w-4" /> },
      { label: "Platform Admin", href: "/platform", icon: <Settings className="h-4 w-4" /> },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, loading, logout, can } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const isStudent = session?.user.role.toUpperCase() === "STUDENT";
  const isAdmission = session?.user.role.toUpperCase() === "ADMISSION";
  const isYouTuber = session?.user.role.toUpperCase() === "YOUTUBER";
  const admissionSecurityPage = isAdmission && pathname === "/settings/security";

  useEffect(() => {
    if (loading) return;
    if (!session) {
      router.replace("/login");
      return;
    }
    if (isYouTuber) {
      router.replace("/youtuber-portal");
      return;
    }
    if (isAdmission && pathname !== "/settings/security" && !pathname.startsWith("/admission-portal")) {
      router.replace("/admission-portal");
      return;
    }
    if (isStudent && pathname !== "/student-portal" && pathname !== "/settings/security") {
      router.replace("/student-portal");
      return;
    }
    if (!isStudent && pathname === "/student-portal") router.replace("/");
  }, [isAdmission, isStudent, isYouTuber, loading, pathname, router, session]);

  const visibleGroups = useMemo(() => {
    const batchGroup: NavGroup = {
      title: "Batch",
      items: batchLinks({ session }, "/batches").map(({ icon: Icon, ...link }) => ({ ...link, icon: <Icon className="h-4 w-4" /> })),
    };
    const consultancyGroup: NavGroup = {
      title: "Accounts – Consultancy",
      items: consultancyLinks({ session }).map(({ icon: Icon, ...link }) => ({ ...link, icon: <Icon className="h-4 w-4" /> })),
    };
    const documentGroup: NavGroup = {
      title: "Documents",
      items: documentLinks({ session }, "/documents").map(({ icon: Icon, ...link }) => ({ ...link, icon: <Icon className="h-4 w-4" /> })),
    };
    const admissionCellItems: NavItem[] = admissionCellLinks({ session }, "/admission-cell").map(({ icon: Icon, ...link }) => ({ ...link, icon: <Icon className="h-4 w-4" /> }));
    const groups = navGroups.map((group) => (group.title === "Admissions" ? { ...group, items: [...group.items, ...admissionCellItems] } : group));
    const organization = groups.length - 1;
    return [...groups.slice(0, organization), consultancyGroup, batchGroup, documentGroup, ...groups.slice(organization)]
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => canOpenPath({ session, can }, item.href)),
      }))
      .filter((group) => group.items.length > 0);
  }, [can, session]);

  if (loading || !session || isYouTuber || (isStudent && pathname !== "/student-portal" && pathname !== "/settings/security") || (!isStudent && pathname === "/student-portal") || (isAdmission && pathname !== "/settings/security" && !pathname.startsWith("/admission-portal"))) {
    return <div className="min-h-screen bg-canvas" />;
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2.5 border-b border-borderline px-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand text-white shadow-sm">
          <GraduationCap className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight text-ink">EduFlow CRM</p>
          <p className="truncate text-[11px] text-ink-muted">
            {session?.user.organization.name || "Admissions Suite"}
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {visibleGroups.map((group) => (
          <div key={group.title}>
            <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              {group.title}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item, index) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <React.Fragment key={item.href}>
                  {item.section && item.section !== group.items[index - 1]?.section && (
                    <p className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-ink-secondary">{item.section}</p>
                  )}
                  <Link
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-brand-soft text-brand"
                        : "text-ink-secondary hover:bg-subtle hover:text-ink",
                    )}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </Link>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-borderline p-3">
        {session ? (
          <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 p-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
              {session.user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-ink">{session.user.name}</p>
              <p className="truncate text-[11px] text-ink-muted">{session.user.email}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg p-1.5 text-ink-muted hover:bg-rose-50 hover:text-rose-600"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : !loading ? (
          <Link
            href="/login"
            className="flex w-full items-center justify-center rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
          >
            Sign In
          </Link>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Desktop Sidebar */}
      {!admissionSecurityPage && (
        <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 border-r border-borderline bg-surface lg:block">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && !admissionSecurityPage && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-[264px] bg-surface shadow-floating">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1.5 text-ink-muted hover:bg-subtle"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-borderline bg-white/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {!admissionSecurityPage && <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-ink-secondary hover:bg-subtle lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>}
          </div>

          <div className="flex items-center gap-2.5">
            {session && (
              <Badge tone={session.workspaceType === "INTERNAL" ? "indigo" : "sky"}>
                {session.workspaceType} Workspace
              </Badge>
            )}

            {!isStudent && <NotificationBell />}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}

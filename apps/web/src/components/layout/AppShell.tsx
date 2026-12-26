"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Building2,
  CalendarClock,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  Handshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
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
import { notificationsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { canOpenPath } from "@/lib/nav-access";
import type { NotificationItem } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  internalOnly?: boolean;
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
        internalOnly: true,
      },
      {
        label: "Applications",
        href: "/admissions/applications",
        icon: <Sparkles className="h-4 w-4" />,
        internalOnly: true,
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
        internalOnly: true,
      },
      {
        label: "Agent Students",
        href: "/agents/students",
        icon: <UserCheck className="h-4 w-4" />,
        internalOnly: true,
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
    title: "Organization",
    items: [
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
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const isStudent = session?.user.role.toUpperCase() === "STUDENT";
  const isAdmission = session?.user.role.toUpperCase() === "ADMISSION";
  const admissionSecurityPage = isAdmission && pathname === "/settings/security";

  useEffect(() => {
    if (loading) return;
    if (!session) {
      router.replace("/login");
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
  }, [isAdmission, isStudent, loading, pathname, router, session]);

  useEffect(() => {
    if (!session) return;
    notificationsApi
      .list()
      .then((res) => setNotifications(unwrapList<NotificationItem>(res).items))
      .catch(() => {});
  }, [session, pathname]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead && !n.readAt).length,
    [notifications],
  );

  const isInternal = session?.workspaceType === "INTERNAL";

  const visibleGroups = useMemo(
    () =>
      navGroups
        .map((group) => ({
          ...group,
          items: group.items.filter(
            (item) => (!item.internalOnly || isInternal) && canOpenPath({ session, can }, item.href),
          ),
        }))
        .filter((group) => group.items.length > 0),
    [can, isInternal, session],
  );

  if (loading || !session || (isStudent && pathname !== "/student-portal" && pathname !== "/settings/security") || (!isStudent && pathname === "/student-portal") || (isAdmission && pathname !== "/settings/security" && !pathname.startsWith("/admission-portal"))) {
    return <div className="min-h-screen bg-canvas" />;
  }

  const markRead = async (id: string) => {
    try {
      await notificationsApi.markRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n)),
      );
    } catch {
      // ignore
    }
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    router.push(`/leads?search=${encodeURIComponent(searchQuery.trim())}`);
  };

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
              {group.items.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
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
            {canOpenPath({ session, can }, "/leads") && <form onSubmit={handleGlobalSearch} className="relative hidden w-full max-w-sm sm:block">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search leads by name, phone, email…"
                className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/15"
              />
            </form>}
          </div>

          <div className="flex items-center gap-2.5">
            {session && (
              <Badge tone={session.workspaceType === "INTERNAL" ? "indigo" : "sky"}>
                {session.workspaceType} Workspace
              </Badge>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                className="relative rounded-lg border border-borderline bg-white p-2 text-ink-secondary hover:bg-subtle hover:text-ink"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-xl border border-borderline bg-white shadow-floating">
                  <div className="flex items-center justify-between border-b border-borderline px-4 py-2.5">
                    <span className="text-xs font-semibold text-ink">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-ink-muted hover:text-ink"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 divide-y divide-borderline overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-ink-muted">
                        You are all caught up.
                      </p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markRead(n.id)}
                          className={cn(
                            "flex w-full flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-slate-50",
                            !n.isRead && !n.readAt && "bg-brand-soft/35",
                          )}
                        >
                          <p className="text-xs font-semibold text-ink">
                            {n.title || (n.type ? n.type.replaceAll("_", " ") : "Notification")}
                          </p>
                          <p className="text-xs text-ink-secondary">
                            {n.payload?.message || n.message || n.body || ""}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}

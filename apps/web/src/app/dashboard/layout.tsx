"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { workspaceApi } from "../../lib/crm-workspace";
import { NotificationBell } from "../../components/notification-bell";
import {
  isWorkspaceRouteAllowed,
  isInternalWorkspace,
  linksForWorkspace,
  type WorkspaceLink,
  type WorkspaceType,
} from "../../lib/workspace-navigation";

const links: readonly WorkspaceLink[] = [
  ["Overview", "/dashboard", "⌂", "leads:read"],
  ["Leads", "/dashboard/leads", "◉", "leads:read"],
  ["Follow-ups", "/dashboard/follow-ups", "◷", "leads:read"],
  ["Reports", "/dashboard/reports", "▥", "reports:read"],
  ["Lead imports", "/dashboard/imports", "⇧", "leads:import"],
  ["Students", "/dashboard/students", "👥", "students:read"],
  ["Payments", "/dashboard/payments", "$", "payments:read"],
  ["Change password", "/dashboard/change-password", "🔐", ""],
  ["Roles & permissions", "/dashboard/roles", "◇", "roles:manage"],
  ["Account security", "/dashboard/security", "▣", ""],
  ["Sessions", "/dashboard/sessions", "▣", "security:sessions"],
];

const requiredPermission = (pathname: string) => {
  if (pathname === "/dashboard") return "leads:read";
  if (pathname === "/dashboard/security") return "";
  if (pathname.endsWith("/security/mfa")) return "security:mfa";
  if (
    pathname === "/dashboard/leads" ||
    pathname.startsWith("/dashboard/leads/")
  )
    return "leads:read";
  if (
    pathname === "/dashboard/follow-ups" ||
    pathname.startsWith("/dashboard/follow-ups/")
  )
    return "leads:read";
  if (
    pathname === "/dashboard/reports" ||
    pathname.startsWith("/dashboard/reports/")
  )
    return "reports:read";
  if (
    pathname === "/dashboard/imports" ||
    pathname.startsWith("/dashboard/imports/")
  )
    return "leads:import";
  if (
    pathname === "/dashboard/employees" ||
    pathname.startsWith("/dashboard/employees/")
  )
    return "users:manage";
  if (
    pathname === "/dashboard/roles" ||
    pathname.startsWith("/dashboard/roles/")
  )
    return "roles:manage";
  if (
    pathname === "/dashboard/sessions" ||
    pathname.startsWith("/dashboard/sessions/")
  )
    return "security:sessions";
  return "";
};

const hasPermission = (
  permissions: Record<string, string>,
  permission: string,
) =>
  !permission ||
  Boolean(permissions[permission] && permissions[permission] !== "NONE");

export default function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [logoutError, setLogoutError] = useState("");
  const [authorizedPath, setAuthorizedPath] = useState("");
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>();
  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      try {
        const response = await workspaceApi.checkSession();
        if (active && response) {
          const profile = await workspaceApi.currentUser();
          if (active) {
            const role = (
              profile.data as unknown as
                | { user?: { role?: string } }
                | undefined
            )?.user?.role;
            if (role === "STUDENT") {
              router.replace("/student/portal");
              return;
            }
            setPermissions(profile.data?.permissions ?? {});
            setWorkspaceType(profile.data?.workspaceType);
            setAuthorizedPath(pathname);
          }
        } else if (active && response === false) router.replace("/login");
      } catch {
        // A network or server failure does not invalidate the refresh session.
      }
    };
    const onPageShow = () => void checkSession();
    const onFocus = () => void checkSession();
    const onStorage = (event: StorageEvent) => {
      if (event.key === "crm:logout") router.replace("/login");
    };
    void checkSession();
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, [router, pathname]);
  async function logout() {
    try {
      await workspaceApi.logout();
      setAuthorizedPath("");
      localStorage.setItem("crm:logout", String(Date.now()));
      router.replace("/login");
    } catch (reason) {
      setLogoutError(
        reason instanceof Error ? reason.message : "Could not sign out.",
      );
    }
  }
  if (
    authorizedPath !== pathname ||
    !workspaceType ||
    !isWorkspaceRouteAllowed(workspaceType, pathname)
  )
    return <main className="min-h-screen bg-slate-100" aria-busy="true" />;
  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 md:flex">
      <aside className="bg-[#173f52] px-4 py-5 text-white md:fixed md:inset-y-0 md:flex md:w-60 md:flex-col md:px-5">
        <Link href="/dashboard" className="flex items-center gap-3 px-2">
          <span className="grid size-10 place-items-center rounded-xl bg-teal-300 font-bold text-[#173f52]">
            N
          </span>
          <span>
            <span className="block text-base font-semibold">CRM Workspace</span>
            <span className="text-xs text-slate-300">Organization team</span>
          </span>
        </Link>
        <p className="mb-2 mt-9 px-3 text-[11px] font-semibold uppercase tracking-[.16em] text-slate-400">
          Workspace
        </p>
        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {linksForWorkspace(workspaceType, links)
            .filter(
              ([label]) =>
                isInternalWorkspace(workspaceType) ||
                !["Students", "Accounts"].includes(label),
            )
            .map(([label, href, icon, permission]) => {
              const active =
                pathname === href ||
                (href !== "/dashboard" && pathname.startsWith(`${href}/`));
              const allowed = hasPermission(permissions, permission);
              const className = `flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${!allowed ? "cursor-not-allowed text-slate-500 opacity-60" : active ? "bg-white/15 font-medium text-white" : "text-slate-300 hover:bg-white/10 hover:text-white"}`;
              return allowed ? (
                <Link key={href} href={href} className={className}>
                  <span className="w-5 text-center text-lg">{icon}</span>
                  {label}
                </Link>
              ) : (
                <span
                  key={href}
                  aria-disabled="true"
                  title="Your role does not have access to this module."
                  className={className}
                >
                  <span className="w-5 text-center text-lg">{icon}</span>
                  {label}
                </span>
              );
            })}
        </nav>
        <div className="mt-auto hidden rounded-xl border border-white/10 bg-white/5 p-3 text-xs leading-5 text-slate-300 md:block">
          <p className="font-medium text-white">Need broader access?</p>
          <p>Ask your organization admin to update your role permissions.</p>
        </div>
        <Link
          href="/platform/organizations"
          className="mt-5 hidden px-3 text-xs text-slate-400 hover:text-white md:block"
        >
          Platform administration ↗
        </Link>
      </aside>
      <div className="min-w-0 flex-1 md:ml-60">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur md:px-9">
          <div>
            <p className="text-sm font-medium">Your workspace</p>
            <p className="hidden text-xs text-slate-500 sm:block">
              A clear view of your team&apos;s work
            </p>
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell />
            <Link
              href="/dashboard/security"
              className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
            >
              Account & security
            </Link>
            <button
              onClick={() => void logout()}
              className="rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Log out
            </button>
          </div>
        </header>
        {logoutError && (
          <div
            role="alert"
            className="border-b border-rose-200 bg-rose-50 px-5 py-2 text-sm text-rose-800"
          >
            {logoutError}
          </div>
        )}
        {!isWorkspaceRouteAllowed(workspaceType, pathname) ? (
          <main className="mx-auto max-w-3xl p-6 md:p-10">
            <h1 className="text-2xl font-semibold">Page unavailable</h1>
            <p className="mt-2 text-sm text-slate-600">
              This page is not available in this workspace.
            </p>
          </main>
        ) : requiredPermission(pathname) &&
          !hasPermission(permissions, requiredPermission(pathname)) ? (
          <main className="mx-auto max-w-3xl p-6 md:p-10">
            <h1 className="text-2xl font-semibold">Access unavailable</h1>
            <p className="mt-2 text-sm text-slate-600">
              Your role does not have permission to open this page. Ask your
              organization administrator to update your role permissions.
            </p>
          </main>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

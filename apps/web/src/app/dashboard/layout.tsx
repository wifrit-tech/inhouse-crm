"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "../../components/app-shell";
import { workspaceApi } from "../../lib/crm-workspace";
import {
  groupWorkspaceLinks,
  isWorkspaceRouteAllowed,
  linksForWorkspace,
  SAAS_LINKS,
  type WorkspaceType,
} from "../../lib/workspace-navigation";

const requiredPermission = (pathname: string) => {
  if (pathname === "/dashboard") return "leads:read";
  if (pathname === "/dashboard/security") return "";
  if (pathname.endsWith("/security/mfa")) return "security:mfa";
  if (["/dashboard/leads", "/dashboard/follow-ups"].some((route) => pathname === route || pathname.startsWith(`${route}/`))) return "leads:read";
  if (pathname === "/dashboard/reports" || pathname.startsWith("/dashboard/reports/")) return "reports:read";
  if (pathname === "/dashboard/imports" || pathname.startsWith("/dashboard/imports/")) return "leads:import";
  if (pathname === "/dashboard/branches" || pathname.startsWith("/dashboard/branches/")) return "branches:read";
  if (pathname === "/dashboard/employees" || pathname.startsWith("/dashboard/employees/")) return "users:manage";
  if (pathname === "/dashboard/roles" || pathname.startsWith("/dashboard/roles/")) return "roles:manage";
  if (pathname === "/dashboard/sessions" || pathname.startsWith("/dashboard/sessions/")) return "security:sessions";
  return "";
};
const hasPermission = (permissions: Record<string, string>, permission: string) => !permission || Boolean(permissions[permission] && permissions[permission] !== "NONE");

export default function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname(); const router = useRouter();
  const [logoutError, setLogoutError] = useState(""); const [authorizedPath, setAuthorizedPath] = useState("");
  const [permissions, setPermissions] = useState<Record<string, string>>({}); const [workspaceType, setWorkspaceType] = useState<WorkspaceType>(); const [userLabel, setUserLabel] = useState("");
  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      try {
        const response = await workspaceApi.checkSession();
        if (active && response) {
          const profile = await workspaceApi.currentUser();
          if (active) {
            if (profile.data.role === "STUDENT") { router.replace("/student/portal"); return; }
            setPermissions(profile.data.permissions ?? {}); setWorkspaceType(profile.data.workspaceType); setUserLabel(profile.data.name ?? ""); setAuthorizedPath(pathname);
          }
        } else if (active && response === false) router.replace("/login");
      } catch { /* Keep the refresh session available after a transient failure. */ }
    };
    const onPageShow = () => void checkSession(); const onFocus = () => void checkSession();
    const onStorage = (event: StorageEvent) => { if (event.key === "crm:logout") router.replace("/login"); };
    void checkSession(); window.addEventListener("pageshow", onPageShow); window.addEventListener("focus", onFocus); window.addEventListener("storage", onStorage);
    return () => { active = false; window.removeEventListener("pageshow", onPageShow); window.removeEventListener("focus", onFocus); window.removeEventListener("storage", onStorage); };
  }, [router, pathname]);
  async function logout() {
    try { await workspaceApi.logout(); setAuthorizedPath(""); localStorage.setItem("crm:logout", String(Date.now())); router.replace("/login"); }
    catch (reason) { setLogoutError(reason instanceof Error ? reason.message : "Could not sign out."); }
  }
  const groups = useMemo(() => groupWorkspaceLinks(linksForWorkspace(workspaceType, SAAS_LINKS).filter(([, , , permission]) => hasPermission(permissions, permission))), [workspaceType, permissions]);
  if (authorizedPath !== pathname || !workspaceType) return <main className="min-h-screen bg-[#F3F6F7]" aria-busy="true" />;
  const routePermission = requiredPermission(pathname);
  return <AppShell title="Your workspace" groups={groups} pathname={pathname} onLogout={() => void logout()} logoutError={logoutError} userLabel={userLabel}>
    {!isWorkspaceRouteAllowed(workspaceType, pathname) ? <section className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-sm"><h1 className="text-2xl font-semibold">Page unavailable</h1><p className="mt-2 text-sm text-slate-600">This page is not available in this workspace.</p></section> : routePermission && !hasPermission(permissions, routePermission) ? <section className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-sm"><h1 className="text-2xl font-semibold">Access unavailable</h1><p className="mt-2 text-sm text-slate-600">Your role does not have permission to open this page. Ask your organization administrator to update its permissions.</p></section> : children}
  </AppShell>;
}

"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppShell } from "../../components/app-shell";
import { workspaceApi } from "../../lib/crm-workspace";
import { ADMISSION_LINKS, groupWorkspaceLinks } from "../../lib/workspace-navigation";

export default function AdmissionLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [authorizedPath, setAuthorizedPath] = useState("");

  useEffect(() => {
    let active = true;
    const verifySession = async () => {
      try {
        const session = await workspaceApi.checkSession();
        if (!session) {
          if (active) setAuthorizedPath("");
          router.replace("/login");
          return;
        }
        const profile = await workspaceApi.currentUser();
        if (!active) return;
        if (
          profile.data.workspaceType !== "INTERNAL" ||
          !["ADMISSION", "CRM_ORGANIZATION_ADMIN"].includes(profile.data.role)
        ) {
          router.replace("/dashboard");
          return;
        }
        if (
          profile.data.role === "ADMISSION" &&
          pathname === "/admission/assignments"
        ) {
          router.replace("/admission");
          return;
        }
        setPermissions(profile.data.permissions ?? {});
        setIsAdmin(profile.data.role === "CRM_ORGANIZATION_ADMIN");
        setAllowed(true);
        setAuthorizedPath(pathname);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not verify admission access.");
      }
    };
    const onPageShow = () => { setAuthorizedPath(""); void verifySession(); };
    const onFocus = () => void verifySession();
    const onStorage = (event: StorageEvent) => { if (event.key === "crm:logout") { setAuthorizedPath(""); router.replace("/login"); } };
    void verifySession();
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
      setAllowed(false);
      setAuthorizedPath("");
      localStorage.setItem("crm:logout", String(Date.now()));
      router.replace("/login");
    } catch (reason) {
      setLogoutError(reason instanceof Error ? reason.message : "Could not sign out.");
    }
  }

  if (!allowed || authorizedPath !== pathname)
    return (
      <main className="grid min-h-screen place-items-center bg-neutral-50 p-6">
        {error ? (
          <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">
            {error}
          </p>
        ) : (
          <p role="status">Loading admission portal…</p>
        )}
      </main>
    );

  const visibleLinks = ADMISSION_LINKS.filter(
    ([, href, , permission]) =>
      href === "/admission/associate-agent-students" ||
      ((href !== "/admission/assignments" || isAdmin) &&
        permissions[permission] &&
        permissions[permission] !== "NONE"),
  );
  return <AppShell title="Admissions" pathname={pathname} groups={groupWorkspaceLinks(visibleLinks)} onLogout={() => void logout()} logoutError={logoutError} userLabel={isAdmin ? "Organization admin" : "Admission team"}>{children}</AppShell>;
}

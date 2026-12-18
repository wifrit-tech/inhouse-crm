"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PortalShell } from "../../components/portal-shell";
import { workspaceApi } from "../../lib/crm-workspace";
import { ADMISSION_LINKS } from "../../lib/workspace-navigation";

export default function AdmissionLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void workspaceApi
      .checkSession()
      .then(async (session) => {
        if (!session) {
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
      })
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not verify admission access.",
          );
      });
    return () => {
      active = false;
    };
  }, [router, pathname]);

  if (!allowed)
    return (
      <main className="grid min-h-screen place-items-center bg-slate-100 p-6">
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
  return (
    <PortalShell
      brand="Education CRM"
      title="Admissions"
      pathname={pathname}
      links={visibleLinks}
      securityHref="/dashboard/security"
    >
      {children}
    </PortalShell>
  );
}

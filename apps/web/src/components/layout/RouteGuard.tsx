"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { AppShell } from "@/components/layout/AppShell";
import { Card } from "@/components/ui/Card";
import { canOpenPath } from "@/lib/nav-access";

/** Replaces a page the user may not open, so the page itself never runs or keeps calling the API. */
export function RouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const auth = useAuth();

  if (canOpenPath(auth, pathname)) return <>{children}</>;

  return (
    <AppShell>
      <Card className="mx-auto mt-10 max-w-md p-8 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
        <h1 className="mt-3 text-base font-semibold text-ink">Access Denied</h1>
        <p className="mt-1 text-sm text-ink-secondary">
          You do not have permission to open this page. Ask your organization admin if you need access.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
        >
          Go to Dashboard
        </Link>
      </Card>
    </AppShell>
  );
}

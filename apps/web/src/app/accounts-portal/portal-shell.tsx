"use client";

import { Fragment, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CreditCard, Landmark, LayoutDashboard, ListChecks, LogOut, UserCheck, Wallet } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { Badge } from "@/components/ui/Badge";
import { ADMISSION_CELL, admissionCellLinks } from "@/features/admission-cell/nav";
import { batchLinks } from "@/features/batches/nav";
import { consultancyLinks } from "@/features/consultancy/nav";
import { documentLinks } from "@/features/documents/nav";
import { PAPERS, paperLinks } from "@/features/hard-copies/nav";
import { cn } from "@/lib/cn";

const items: Array<{ label: string; href: string; icon: typeof Wallet; permission?: string }> = [
  { label: "Dashboard", href: "/accounts-portal", icon: LayoutDashboard },
  { label: "Payments", href: "/accounts-portal/payments", icon: CreditCard },
  // Both need the permission to manage payments, as in the API.
  { label: "Payment Attempts", href: "/accounts-portal/attempts", icon: ListChecks, permission: "payments:write" },
  { label: "Receiving Accounts", href: "/accounts-portal/accounts", icon: Landmark, permission: "payments:write" },
];

export function AccountsPortalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, loading, logout, can } = useAuth();
  const allowed =
    session?.workspaceType === "INTERNAL" && session.user.role.toUpperCase() === "ACCOUNTS";
  // These open the shared staff pages, and only when an Organization Admin has allowed them.
  const sharedGroups: Array<{ title: string; links: Array<{ label: string; href: string; icon: typeof Wallet; section?: string }> }> = [
    { title: "Accounts – Consultancy", links: consultancyLinks({ session }) },
    { title: "Batch", links: batchLinks({ session }, "/batches") },
    { title: "Documents", links: documentLinks({ session }, "/documents") },
    { title: PAPERS, links: paperLinks({ session }, "") },
    { title: ADMISSION_CELL, links: admissionCellLinks({ session }, "/admission-cell") },
  ].filter(({ links }) => links.length > 0);
  const title = items.find(({ href }) => href === pathname)?.label ?? "Dashboard";

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace("/login");
    else if (!allowed) router.replace("/");
  }, [allowed, loading, router, session]);

  if (loading || !session || !allowed) return <div className="min-h-screen bg-slate-50" />;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 md:flex">
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white md:sticky md:top-0 md:h-screen md:w-64 md:border-b-0 md:border-r">
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-100 px-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#5B45FF] text-white shadow-sm">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight text-slate-900">Accounts Portal</p>
            <p className="truncate text-xs text-slate-500">{session.user.organization.name}</p>
          </div>
        </div>

        <nav className="space-y-1 p-3 md:flex-1 md:overflow-y-auto">
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Finance &amp; Accounts
          </p>
          {items.filter(({ permission }) => !permission || can(permission)).map(({ label, href, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition",
                  active ? "bg-indigo-50 font-semibold text-brand" : "text-slate-600 hover:bg-slate-50",
                )}
              >
                <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                <span>{label}</span>
              </Link>
            );
          })}
          {sharedGroups.map(({ title: heading, links }) => (
            <div key={heading} className="space-y-1">
              <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{heading}</p>
              {links.map(({ label, href, icon: Icon, section }, index) => (
                <Fragment key={href}>
                  {section && section !== heading && section !== links[index - 1]?.section && <p className="px-3 pb-1 pt-1.5 text-xs font-medium text-slate-500">{section}</p>}
                  <Link href={href} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50">
                    <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>{label}</span>
                  </Link>
                </Fragment>
              ))}
            </div>
          ))}
          <div
            aria-disabled="true"
            className="flex w-full cursor-not-allowed items-start gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-400"
          >
            <UserCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p>Student Fee Profiles</p>
              <Badge className="mt-1 border-0 px-2 text-[10px]">Coming soon</Badge>
            </div>
          </div>
        </nav>

        <div className="border-t border-slate-100 p-3">
          <div className="flex items-center justify-between rounded-xl p-2 transition hover:bg-slate-50">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">
                {session.user.name.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">{session.user.name}</p>
                <p className="truncate text-xs text-slate-500">{session.user.customRole?.name || "Accounts Officer"}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:text-slate-600"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-6">
          <div className="flex min-w-0 items-center gap-2 whitespace-nowrap text-sm text-slate-500">
            <span className="font-semibold text-slate-900">{title}</span>
            <span>•</span>
            <span className="truncate">Accounts Department</span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden items-center gap-1.5 rounded-full border border-indigo-100 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
              ACCOUNTS PORTAL
            </span>
            <NotificationBell />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}

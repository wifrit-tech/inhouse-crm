"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { WorkspaceLink } from "../lib/workspace-navigation";
import { NotificationBell } from "./notification-bell";

type PortalShellProps = {
  brand: string;
  title: string;
  pathname: string;
  links: readonly WorkspaceLink[];
  securityHref: string;
  children: ReactNode;
};

export function PortalShell({ brand, title, pathname, links, securityHref, children }: PortalShellProps) {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 md:flex">
      <aside className="bg-[#123c4d] p-5 text-white md:fixed md:inset-y-0 md:w-64">
        <div className="block rounded-xl px-3 py-4">
          <span className="text-xs font-semibold uppercase tracking-widest text-teal-200">{brand}</span>
          <span className="mt-1 block text-xl font-semibold">{title}</span>
        </div>
        <nav aria-label={`${title} navigation`} className="mt-6 flex gap-2 overflow-x-auto md:flex-col">
          {links.map(([label, href, icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}
              className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-3 text-sm ${pathname === href || pathname.startsWith(`${href}/`) ? "bg-white/15 font-semibold" : "text-slate-200 hover:bg-white/10"}`}
            >
              <span aria-hidden="true">{icon}</span>{label}
            </Link>
          ))}
        </nav>
        <Link className="mt-8 inline-flex rounded-lg px-3 py-2 text-xs text-slate-300 hover:bg-white/10" href={securityHref}>Account security</Link>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:ml-64 md:p-8"><div className="mb-4 flex justify-end"><NotificationBell fallbackHref={pathname.startsWith("/admission") ? "/admission" : "/dashboard"} /></div>{children}</main>
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import { AppShell } from "./app-shell";
import type { WorkspaceLink } from "../lib/workspace-navigation";

type PortalShellProps = {
  brand: string;
  title: string;
  pathname: string;
  links: readonly WorkspaceLink[];
  securityHref: string;
  children: ReactNode;
  userLabel?: string;
  onLogout?: () => void;
  logoutError?: string;
};

export function PortalShell({ brand, title, pathname, links, securityHref, children, userLabel, onLogout, logoutError }: PortalShellProps) {
  const shellLinks = links.some(([, href]) => href === securityHref)
    ? links
    : [...links, ["Account security", securityHref, "settings", ""] as const];
  return <AppShell title={title} brand={brand} pathname={pathname} groups={[{ label: title, links: shellLinks }]} accountHref={securityHref} userLabel={userLabel} onLogout={onLogout} logoutError={logoutError}>{children}</AppShell>;
}

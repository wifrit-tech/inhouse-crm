"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Building2, ChartNoAxesCombined, ChevronDown, ChevronLeft, Clock3, CreditCard,
  FileText, GraduationCap, House, List, LogOut, Menu, Search, Settings2,
  ShieldCheck, Upload, UserRound, UsersRound, X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./ui";
import { NotificationBell } from "./notification-bell";
import type { WorkspaceLink, WorkspaceNavGroup } from "../lib/workspace-navigation";

const iconForLink = (link: WorkspaceLink) => {
  const [, href] = link;
  if (href === "/dashboard" || href === "/admission") return House;
  if (href.includes("follow-ups")) return Clock3;
  if (href.includes("reports")) return ChartNoAxesCombined;
  if (href.includes("imports")) return Upload;
  if (href.includes("payments")) return CreditCard;
  if (href.includes("colleges") || href.includes("branches")) return Building2;
  if (href.includes("students")) return GraduationCap;
  if (href.includes("applications")) return FileText;
  if (href.includes("employees") || href.includes("roles") || href.includes("assignments")) return UsersRound;
  if (href.includes("sessions")) return ShieldCheck;
  if (href.includes("lookups")) return List;
  return Settings2;
};

type AppShellProps = {
  title: string;
  groups: readonly WorkspaceNavGroup[];
  pathname?: string;
  children: ReactNode;
  onLogout?: () => void;
  logoutError?: string;
  userLabel?: string;
  accountHref?: string;
  brand?: string;
};

const displayGroup = (label: string) => label.toLowerCase() === "students & admissions" ? "Students & Admissions" : label;

function routeTitle(pathname: string, activeLink: WorkspaceLink | undefined, fallback: string) {
  const special: Array<[string, string]> = [
    ["/admission/associate-agent-students/import/duplicate-review", "Duplicate review"],
    ["/admission/associate-agent-students/students/new", "Register student"],
    ["/admission/associate-agent-students/import", "Import students"],
    ["/admission/associate-agent-students/students", "Agent students"],
    ["/dashboard/leads/register/", "Student registration"],
    ["/dashboard/leads/detail/", "Lead details"],
    ["/dashboard/change-password/", "Change password"],
    ["/admission/students/", "Application details"],
    ["/admission/colleges/", "College details"],
    ["/dashboard/students/", "Student details"],
  ];
  const matched = special.find(([path]) => path.endsWith("/") ? pathname.startsWith(path) : pathname === path);
  if (matched) return matched[1];
  if (pathname.endsWith("/security/mfa")) return "Multi-factor authentication";
  if (pathname.endsWith("/security")) return "Account security";
  if (activeLink && pathname === activeLink[1]) return activeLink[0];
  if (pathname === "/dashboard" || pathname === "/admission") return "Overview";
  const segment = pathname.split("/").filter(Boolean).at(-1) ?? fallback;
  return /^[a-z0-9-]+$/i.test(segment) ? segment.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : fallback;
}

function AppShellContent({ title, groups, pathname, children, onLogout, logoutError, userLabel, accountHref, brand }: Omit<AppShellProps, "pathname"> & { pathname: string }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState("");
  const reducedMotion = useReducedMotion();
  const mobileNavRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const allLinks = groups.flatMap((group) => group.links);
  const activeLink = allLinks.filter(([, href]) => href === pathname || (href !== "/dashboard" && href !== "/admission" && pathname.startsWith(`${href}/`))).sort((a, b) => b[1].length - a[1].length)[0];
  const activeHref = activeLink?.[1];
  const query = menuSearch.trim().toLocaleLowerCase();
  const visibleGroups = groups.map((group) => ({
    ...group,
    label: displayGroup(group.label),
    links: group.links.filter(([label, href]) => !query || label.toLocaleLowerCase().includes(query) || activeHref === href),
  })).filter((group) => group.links.length > 0);
  const routeLabel = routeTitle(pathname, activeLink, title);
  const activeGroup = groups.find((group) => group.links.some(([, href]) => href === activeHref));
  const sectionLabel = activeGroup ? displayGroup(activeGroup.label) : pathname.startsWith("/admission") ? "Students & Admissions" : "Workspace";
  const isHome = pathname === "/dashboard" || pathname === "/admission";
  const breadcrumbs = isHome ? [sectionLabel, routeLabel] : activeLink ? [sectionLabel, activeLink[0], ...(routeLabel === activeLink[0] ? [] : [routeLabel])] : [sectionLabel, routeLabel];
  const settingsHref = accountHref ?? (pathname.startsWith("/admission") ? "/admission/profile" : "/dashboard/security");

  useEffect(() => {
    if (!mobileOpen) return;
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const root = mobileNavRef.current;
    const trigger = menuButtonRef.current;
    const focusable = () => Array.from(root?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []);
    focusable()[0]?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setMobileOpen(false); trigger?.focus(); return; }
      if (event.key !== "Tab") return;
      const nodes = focusable();
      if (!nodes.length) { event.preventDefault(); root?.focus(); }
      else if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0].focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = bodyOverflow; document.removeEventListener("keydown", onKeyDown); trigger?.focus(); };
  }, [mobileOpen]);

  useEffect(() => {
    if (!profileOpen) return;
    const onPointerDown = (event: PointerEvent) => { if (event.target instanceof Node && !profileRef.current?.contains(event.target)) setProfileOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setProfileOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [profileOpen]);

  const sidebar = (mobile = false) => <>
    <div className={`flex h-16 shrink-0 items-center gap-3 border-b border-slate-700 px-4 ${sidebarCollapsed && !mobile ? "justify-center" : ""}`}>
      <span className="grid size-9 shrink-0 place-items-center rounded-control bg-primary text-sm font-bold text-white">E</span>
      {(!sidebarCollapsed || mobile) && <span className="min-w-0"><span className="block truncate text-sm font-semibold tracking-tight text-white">{brand}</span><span className="mt-0.5 block truncate text-[11px] text-sidebar-text">Consultancy workspace</span></span>}
      {mobile && <button className="ml-auto rounded-control p-2 text-sidebar-text hover:bg-slate-800 hover:text-white lg:hidden" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><X size={18} /></button>}
    </div>
    <nav aria-label="Main navigation" className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-2.5 py-5">
      {visibleGroups.map((group) => {
        const isOpen = !collapsedGroups.includes(group.label);
        return <section key={group.label} className="min-w-0">
          {(!sidebarCollapsed || mobile) && <button type="button" aria-expanded={isOpen} onClick={() => setCollapsedGroups((current) => isOpen ? [...current, group.label] : current.filter((label) => label !== group.label))} className="flex min-h-8 w-full items-center justify-between gap-2 px-2 text-left text-[10px] font-semibold uppercase tracking-[.14em] text-sidebar-text hover:text-white"><span className="whitespace-nowrap">{group.label}</span><ChevronDown aria-hidden="true" size={14} className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} /></button>}
          <AnimatePresence initial={false}>{(isOpen || (sidebarCollapsed && !mobile)) && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: reducedMotion ? 0 : 0.16 }} className="overflow-hidden"><div className="space-y-1 pt-1">
            {group.links.map((link) => {
              const [label, href] = link;
              const Icon = iconForLink(link);
              const selected = href === activeHref;
              return <Link key={href} href={href} title={sidebarCollapsed && !mobile ? label : undefined} aria-current={selected ? "page" : undefined} onClick={() => setMobileOpen(false)} className={`group relative flex min-h-10 min-w-0 items-center gap-3 rounded-control px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${sidebarCollapsed && !mobile ? "justify-center px-2" : ""} ${selected ? "bg-sidebar-active text-white" : "text-sidebar-text hover:bg-slate-800 hover:text-white"}`}>
                <Icon aria-hidden="true" size={17} strokeWidth={1.9} />{(!sidebarCollapsed || mobile) && <span className="truncate">{label}</span>}
                {selected && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-white" />}
              </Link>;
            })}
          </div></motion.div>}</AnimatePresence>
        </section>;
      })}
      {!visibleGroups.length && <p className="px-3 py-2 text-sm text-sidebar-text">No menu items found.</p>}
    </nav>
    <div className="shrink-0 border-t border-slate-700 p-3">
      {onLogout && <Button variant="ghost" onClick={onLogout} title={sidebarCollapsed && !mobile ? "Log out" : undefined} className={`!min-h-10 w-full justify-start px-3 text-[13px] text-sidebar-text hover:bg-slate-800 hover:text-white ${sidebarCollapsed && !mobile ? "justify-center px-2" : ""}`}><LogOut size={17} />{(!sidebarCollapsed || mobile) && "Log out"}</Button>}
    </div>
  </>;

  return <div className="min-h-dvh overflow-x-clip bg-neutral-50 text-neutral-950 lg:flex">
    <aside className={`fixed inset-y-0 left-0 z-30 hidden h-dvh flex-col overflow-hidden border-r border-slate-700 bg-sidebar transition-[width] duration-200 lg:flex ${sidebarCollapsed ? "w-[76px]" : "w-[264px]"}`}>{sidebar()}</aside>
    <AnimatePresence>{mobileOpen && <motion.div className="fixed inset-0 z-40 bg-neutral-950/55 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileOpen(false); }}>
      <motion.aside id="mobile-workspace-navigation" ref={mobileNavRef} role="dialog" aria-modal="true" aria-label="Mobile navigation" tabIndex={-1} className="flex h-dvh w-[min(86vw,320px)] flex-col overflow-hidden border-r border-slate-700 bg-sidebar shadow-overlay" initial={{ x: reducedMotion ? 0 : -24 }} animate={{ x: 0 }} exit={{ x: reducedMotion ? 0 : -24 }} transition={{ duration: reducedMotion ? 0 : 0.2 }}>{sidebar(true)}</motion.aside>
    </motion.div>}</AnimatePresence>
    <div className={`min-w-0 flex-1 transition-[margin] duration-200 ${sidebarCollapsed ? "lg:ml-[76px]" : "lg:ml-[264px]"}`}>
      <header className="sticky top-0 z-20 flex min-h-[68px] min-w-0 items-center gap-2 border-b border-neutral-300 bg-white/95 px-3 backdrop-blur sm:gap-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <button ref={menuButtonRef} onClick={() => setMobileOpen(true)} aria-label="Open navigation" aria-expanded={mobileOpen} aria-controls="mobile-workspace-navigation" className="grid size-9 shrink-0 place-items-center rounded-control border border-neutral-500 text-neutral-700 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"><Menu size={18} /></button>
          <button onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} className="hidden size-9 shrink-0 place-items-center rounded-control text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:grid"><ChevronLeft size={17} className={`transition-transform ${sidebarCollapsed ? "rotate-180" : ""}`} /></button>
          <div className="min-w-0"><div aria-label="Breadcrumb" className="hidden items-center gap-1.5 overflow-hidden text-[11px] font-medium text-neutral-700 sm:flex">{breadcrumbs.map((crumb, index) => <span key={`${crumb}-${index}`} className={`whitespace-nowrap ${index === breadcrumbs.length - 1 ? "truncate text-neutral-950" : ""}`}>{index > 0 && <span aria-hidden="true" className="mr-1.5 text-neutral-500">/</span>}{crumb}</span>)}</div><h1 className="truncate text-sm font-semibold tracking-tight text-neutral-950">{routeLabel}</h1></div>
        </div>
        <label className="relative block w-[92px] shrink-0 sm:w-52"><span className="sr-only">Search menu</span><Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-700" /><input aria-label="Search menu" type="search" value={menuSearch} onChange={(event) => setMenuSearch(event.target.value)} placeholder="Search menu" className="min-h-10 w-full rounded-control border border-neutral-500 bg-white pl-8 pr-2 text-xs text-neutral-950 outline-none placeholder:text-neutral-700 focus:border-primary focus:ring-2 focus:ring-primary/15 sm:text-sm" /></label>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3"><NotificationBell fallbackHref={pathname.startsWith("/admission") ? "/admission" : "/dashboard"} />
          {userLabel && <div ref={profileRef} className="relative border-l border-neutral-300 pl-1.5 sm:pl-3"><button type="button" aria-haspopup="menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((value) => !value)} className="flex min-h-10 items-center gap-1.5 rounded-control px-1.5 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:gap-2 sm:px-2"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">{userLabel.slice(0, 1).toUpperCase()}</span><span className="hidden max-w-36 truncate text-left text-xs font-medium text-neutral-700 sm:block">{userLabel}</span><ChevronDown size={14} className="hidden text-neutral-700 sm:block" /></button>
            <AnimatePresence>{profileOpen && <motion.div role="menu" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className="absolute right-0 top-12 z-30 w-52 rounded-card border border-neutral-300 bg-white p-1.5 shadow-raised"><div className="border-b border-neutral-300 px-3 py-2"><p className="text-[11px] text-neutral-700">Signed in as</p><p className="truncate text-xs font-semibold text-neutral-950">{userLabel}</p></div><Link role="menuitem" href={settingsHref} onClick={() => setProfileOpen(false)} className="mt-1 flex items-center gap-2 rounded-control px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100"><UserRound size={15} />Account settings</Link>{onLogout && <button role="menuitem" onClick={() => { setProfileOpen(false); onLogout(); }} className="flex w-full items-center gap-2 rounded-control px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100"><LogOut size={15} />Log out</button>}</motion.div>}</AnimatePresence>
          </div>}
        </div>
      </header>
      {logoutError && <div role="alert" className="border-b border-danger/30 bg-danger-soft px-5 py-2 text-sm text-danger">{logoutError}</div>}
      <main className="mx-auto min-h-[calc(100dvh-68px)] w-full max-w-[1600px] min-w-0 overflow-x-clip p-4 sm:p-6 lg:p-8">{children}</main>
    </div>
  </div>;
}

export function AppShell(props: AppShellProps) {
  const routePath = usePathname();
  const pathname = props.pathname ?? routePath;
  return <AppShellContent key={pathname} {...props} pathname={pathname} />;
}

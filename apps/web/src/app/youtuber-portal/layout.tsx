"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, Menu, Settings, Users, X, Youtube } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { cn } from "@/lib/cn";
import { ProfileProvider } from "./profile-context";
import { UserMenu } from "./user-menu";

const items = [
  { label: "Dashboard", href: "/youtuber-portal", icon: LayoutDashboard },
  { label: "My Students", href: "/youtuber-portal/students", icon: Users },
  { label: "Personal Settings", href: "/youtuber-portal/settings", icon: Settings },
];

/** The YouTuber's own workspace. The API limits these logins to it. */
export default function YouTuberPortalLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const allowed = session?.user.role.toUpperCase() === "YOUTUBER";

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace("/login");
    else if (!allowed) router.replace("/");
  }, [allowed, loading, router, session]);

  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  if (loading || !session || !allowed) return <div className="min-h-screen bg-canvas" />;

  return (
    <ProfileProvider>
    <div className="min-h-screen bg-canvas text-ink lg:pl-64">
      {menuOpen && <div aria-hidden="true" className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-sm lg:hidden" onClick={() => setMenuOpen(false)} />}

      <aside
        id="youtuber-menu"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-borderline bg-white transition-[transform,visibility] duration-200 motion-reduce:transition-none lg:visible lg:translate-x-0",
          menuOpen ? "visible translate-x-0 shadow-floating" : "invisible -translate-x-full",
        )}
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-borderline px-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FF0000] text-white shadow-sm">
            <Youtube className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">YouTuber Portal</p>
            <p className="truncate text-xs text-ink-secondary">{session.user.organization.name}</p>
          </div>
          <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="rounded-lg p-2 text-ink-secondary hover:bg-subtle lg:hidden">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav aria-label="Main menu" className="flex-1 space-y-1 overflow-y-auto p-3">
          {items.map(({ label, href, icon: Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                  active ? "bg-brand-soft font-semibold text-brand" : "text-ink-secondary hover:bg-subtle hover:text-ink",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>
      </aside>

      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-borderline bg-white/90 px-4 backdrop-blur sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-controls="youtuber-menu"
            onClick={() => setMenuOpen(true)}
            className="-ml-2 rounded-lg p-2 text-ink-secondary hover:bg-subtle lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
        <UserMenu name={session.user.name} email={session.user.email} onLogout={() => void logout()} />
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</main>
    </div>
    </ProfileProvider>
  );
}

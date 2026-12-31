"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Bell, CreditCard, Download, FileText, GraduationCap, Headphones, LayoutDashboard, LogOut, Upload } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { cn } from "@/lib/cn";
import { StudentUpdatesProvider, UnreadUpdatesCount } from "./updates-context";

const items = [
  { label: "Dashboard", href: "/student-portal", icon: LayoutDashboard },
  { label: "Updates", href: "/student-portal/updates", icon: Bell },
  { label: "Payments", href: "/student-portal/payments", icon: CreditCard },
  { label: "Form Update", href: "/student-portal/form-update", icon: FileText },
  { label: "File Upload", href: "/student-portal/file-upload", icon: Upload },
  { label: "Downloads", href: "/student-portal/downloads", icon: Download },
  { label: "Help Desk", href: "/student-portal/help-desk", icon: Headphones },
];

export function StudentPortalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, loading, logout } = useAuth();
  const isStudent = session?.user.role.toUpperCase() === "STUDENT";
  const current = items.find((item) => item.href === pathname)?.label ?? "Dashboard";

  useEffect(() => {
    if (loading) return;
    if (!session) router.replace("/login");
    else if (!isStudent) router.replace("/");
  }, [isStudent, loading, router, session]);

  if (loading || !session || !isStudent) return <div className="min-h-screen bg-canvas" />;

  return (
    <StudentUpdatesProvider>
    <div className="min-h-screen bg-canvas lg:flex">
      <aside className="flex w-full shrink-0 flex-col border-b border-borderline bg-white lg:sticky lg:top-0 lg:h-screen lg:w-[248px] lg:border-b-0 lg:border-r">
        <div className="flex h-[76px] items-center gap-3 border-b border-borderline px-5">
          <GraduationCap className="h-7 w-7 text-brand" />
          <span className="text-lg font-semibold tracking-tight text-ink">Student Portal</span>
        </div>
        <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col lg:gap-1 lg:overflow-visible lg:py-6">
          {items.map(({ label, href, icon: Icon }) => {
            const active = pathname === href;
            return <Link key={href} href={href} className={cn("flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors", active ? "bg-brand-soft text-brand" : "text-ink-secondary hover:bg-subtle hover:text-ink")}>
              <Icon className="h-4 w-4" /><span>{label}</span>{href === "/student-portal/updates" && <UnreadUpdatesCount />}
            </Link>;
          })}
        </nav>
        <button onClick={logout} className="flex shrink-0 items-center gap-3 border-t border-borderline px-5 py-4 text-sm text-ink-secondary hover:text-ink"><LogOut className="h-4 w-4" />Log Out</button>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-borderline bg-white px-5 sm:px-8">
          <h1 className="text-xl font-semibold text-ink">{current}</h1>
          <div className="flex items-center gap-3 text-sm text-ink-secondary"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 font-semibold text-ink">{(session.user.name || "S").slice(0, 1).toUpperCase()}</span><span className="hidden sm:block">{session.user.name || "Student"}</span></div>
        </header>
        <div className="mx-auto w-full max-w-[1480px] p-5 sm:p-8">{children}</div>
      </main>
    </div>
    </StudentUpdatesProvider>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, Settings, User } from "lucide-react";
import { cn } from "@/lib/cn";
import { useProfile } from "./profile-context";

const SETTINGS = "/youtuber-portal/settings";

/** With a mouse, hover opens the card and a click opens settings. Touch and keyboard have no hover, so there the icon opens the card. */
export function UserMenu({ name, email, onLogout }: { name: string; email: string; onLogout: () => void }) {
  const router = useRouter();
  const { photoUrl } = useProfile();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className="relative shrink-0"
      onPointerEnter={(event) => event.pointerType === "mouse" && setOpen(true)}
      onPointerLeave={(event) => event.pointerType === "mouse" && setOpen(false)}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label="Your account"
        aria-expanded={open}
        aria-controls="youtuber-account"
        onClick={(event) => {
          if ((event.nativeEvent as PointerEvent).pointerType !== "mouse") return setOpen((current) => !current);
          setOpen(false);
          router.push(SETTINGS);
        }}
        className={cn(
          "flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-brand ring-1 ring-brand/15 transition hover:ring-2 hover:ring-brand/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
          open && "ring-2 ring-brand/40",
        )}
      >
        {photoUrl ? <img src={photoUrl} alt="" className="h-full w-full object-cover" /> : <User className="h-5 w-5" />}
      </button>

      {/* The top padding joins the icon and the card, so the pointer can cross between them. */}
      <div
        id="youtuber-account"
        className={cn(
          "absolute right-0 top-full w-72 max-w-[calc(100vw-2rem)] origin-top-right pt-2 transition-[opacity,transform,visibility] duration-150 motion-reduce:transition-none",
          open ? "visible scale-100 opacity-100" : "invisible scale-95 opacity-0",
        )}
      >
        <div className="overflow-hidden rounded-2xl border border-borderline bg-white shadow-floating">
          <div className="flex items-center gap-3 bg-gradient-to-br from-brand-soft to-white p-4">
            <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-brand to-violet-500 text-base font-semibold text-white">
              {photoUrl ? <img src={photoUrl} alt="" className="h-full w-full object-cover" /> : name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{name}</p>
              <p title={email} className="truncate text-xs text-ink-secondary">{email}</p>
            </div>
          </div>
          <div className="border-t border-borderline p-2">
            <Link
              href={SETTINGS}
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
            >
              <Settings className="h-4 w-4 text-ink-secondary" />
              Personal Settings
            </Link>
            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cx } from "@/components/ui";

type Item = { href: string; label: string; icon: string };

const MAIN: Item[] = [
  { href: "/", label: "Home", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { href: "/tournaments", label: "Tournaments", icon: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" },
  { href: "/leaderboard", label: "Leaderboard", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { href: "/me", label: "Me", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
];

function active(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** Sun/moon switch. Saves the choice for a year so every page (and the next visit) matches. */
function ThemeToggle({ initial }: { initial: "dark" | "light" }) {
  const [mode, setMode] = useState(initial);
  const flip = () => {
    const next = mode === "dark" ? "light" : "dark";
    setMode(next);
    document.documentElement.dataset.theme = next;
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <button type="button" onClick={flip} aria-label={mode === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      title={mode === "dark" ? "Light theme" : "Dark theme"}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-ink-2 hover:text-ink">
      {mode === "dark" ? (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
        </svg>
      )}
    </button>
  );
}

export function TopNav({ isHost, isAdmin, isScorer, isFoodPartner = false, signedIn, theme, unread = 0 }: { isHost: boolean; isAdmin: boolean; isScorer: boolean; isFoodPartner?: boolean; signedIn: boolean; theme: "dark" | "light"; unread?: number }) {
  const path = usePathname();
  const extra: Item[] = [
    ...(isFoodPartner ? [{ href: "/partner", label: "My stall", icon: "" }] : []),
    ...(isScorer && !isHost ? [{ href: "/score", label: "Score", icon: "" }] : []),
    ...(isHost ? [{ href: "/host", label: "Host", icon: "" }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin", icon: "" }] : []),
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-nav/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 md:gap-4 md:px-6">
        <Link href="/" className="flex items-center gap-2 font-black tracking-tight">
          <span className="inline-block h-[26px] w-[26px] rounded-full bg-ball shadow-[inset_-5px_-3px_0_rgba(13,15,17,0.25)]" aria-hidden />
          <span className="text-lg font-bold tracking-[0.08em]">PULSE</span>
        </Link>
        <nav className="ml-4 hidden gap-1 md:flex" aria-label="Main">
          {[...MAIN, ...extra].map((i) => (
            <Link key={i.href} href={i.href}
              className={cx("rounded-[10px] px-3 py-2 text-[15px] font-medium",
                active(path, i.href) ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}>
              {i.label}
            </Link>
          ))}
        </nav>
        <div className="hidden flex-1 md:block" aria-hidden />
        <div className="ml-auto flex items-center gap-2 md:hidden">
          {isHost && <Link href="/host/new" className="rounded-full bg-ball px-3 py-1.5 text-xs font-bold text-[#0d0f11]">+ New</Link>}
          {extra.map((i) => (
            <Link key={i.href} href={i.href}
              className={cx("rounded-full border px-3 py-1.5 text-xs font-bold",
                active(path, i.href) ? "border-ink bg-ink text-bg" : "border-line text-ink")}>
              {i.label}
            </Link>
          ))}
        </div>
        {isHost && (
          <Link href="/host/new" className="hidden rounded-[10px] bg-ball px-4 py-2.5 text-sm font-bold text-[#0d0f11] hover:brightness-105 md:inline-block">
            + New tournament
          </Link>
        )}
        {!signedIn && (
          <Link href="/login" className="hidden rounded-[10px] bg-brand px-4 py-2.5 text-sm font-semibold text-brand-ink md:inline-block">
            Sign in
          </Link>
        )}
        {signedIn && (
          <Link href="/me/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
            className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-ink-2 hover:text-ink">
            <Icon d="M15 17h5l-1.4-1.4a2 2 0 0 1-.6-1.4V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0" />
            {unread > 0 && (
              <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-live px-1 text-[11px] font-bold text-white" aria-hidden>
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Link>
        )}
        <ThemeToggle initial={theme} />
      </div>
    </header>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-nav/95 backdrop-blur md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="mx-auto grid max-w-md grid-cols-4">
        {MAIN.map((i) => {
          const on = active(path, i.href);
          return (
            <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined}
              className={cx("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold",
                on ? "text-brand" : "text-ink-3")}>
              <Icon d={i.icon} />
              {i.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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

export function TopNav({ isHost, isAdmin, isScorer, signedIn }: { isHost: boolean; isAdmin: boolean; isScorer: boolean; signedIn: boolean }) {
  const path = usePathname();
  const extra: Item[] = [
    ...(isScorer && !isHost ? [{ href: "/score", label: "Score", icon: "" }] : []),
    ...(isHost ? [{ href: "/host", label: "Host", icon: "" }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin", icon: "" }] : []),
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-4">
        <Link href="/" className="flex items-center gap-2 font-black tracking-tight">
          <span className="inline-block h-6 w-6 rounded-full bg-ball ring-2 ring-brand" aria-hidden />
          <span className="text-lg">PULSE</span>
        </Link>
        <nav className="ml-4 hidden gap-1 md:flex" aria-label="Main">
          {[...MAIN, ...extra].map((i) => (
            <Link key={i.href} href={i.href}
              className={cx("rounded-lg px-3 py-2 text-sm font-semibold",
                active(path, i.href) ? "bg-brand-soft text-brand" : "text-ink-2 hover:text-ink")}>
              {i.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 md:hidden">
          {isHost && <Link href="/host/new" className="rounded-full bg-ball px-3 py-1 text-xs font-bold text-[#10200b]">+ New</Link>}
          {extra.map((i) => (
            <Link key={i.href} href={i.href}
              className={cx("rounded-full px-3 py-1 text-xs font-bold",
                active(path, i.href) ? "bg-brand text-brand-ink" : "bg-brand-soft text-brand")}>
              {i.label}
            </Link>
          ))}
        </div>
        {isHost && (
          <Link href="/host/new" className="hidden rounded-lg bg-ball px-3 py-2 text-sm font-bold text-[#10200b] hover:opacity-90 md:ml-auto md:inline-block">
            + New tournament
          </Link>
        )}
        {!signedIn && (
          <Link href="/login" className="ml-auto hidden rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-brand-ink md:inline-block">
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}

export function BottomNav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur md:hidden"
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

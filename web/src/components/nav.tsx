"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { NotificationBell } from "@/components/notification-bell";

type Item = { href: string; label: string; icon: string };

const MAIN: Item[] = [
  { href: "/", label: "Home", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { href: "/tournaments", label: "Tournaments", icon: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" },
  { href: "/leaderboard", label: "Leaderboard", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { href: "/me", label: "Profile", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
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

/** A small dropdown: closes on outside click, Escape, or when the page changes. */
function Menu({ button, label, align = "right", children }: { button: (open: boolean) => React.ReactNode; label: string; align?: "left" | "right"; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const [at, setAt] = useState(path);
  if (at !== path) { setAt(path); setOpen(false); }
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}>
        {button(open)}
      </button>
      {open && (
        <div role="menu" className={cx("pop absolute top-full z-40 mt-2 w-56 rounded-2xl border border-line bg-surface p-1.5 shadow-lg",
          align === "right" ? "right-0" : "left-1/2 -translate-x-1/2")}>
          {children}
        </div>
      )}
    </div>
  );
}

const menuItem = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[14px] font-medium text-ink hover:bg-surface-2";

export function TopNav({ isHost, isAdmin, isScorer, isFoodPartner = false, signedIn, playerId, theme, initials = "" }: { isHost: boolean; isAdmin: boolean; isScorer: boolean; isFoodPartner?: boolean; signedIn: boolean; playerId: string | null; theme: "dark" | "light"; initials?: string }) {
  const path = usePathname();
  const manage: Item[] = [
    ...(isHost ? [{ href: "/host/new", label: "New tournament", icon: "M12 5v14M5 12h14" }] : []),
    ...(isHost ? [{ href: "/host", label: "Host dashboard", icon: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" }] : []),
    ...(isScorer && !isHost ? [{ href: "/score", label: "Scoring", icon: "M4 20V10M10 20V4M16 20v-7" }] : []),
    ...(isFoodPartner ? [{ href: "/partner", label: "My stall", icon: "M3 9h18l-2 11H5zM8 9V6a4 4 0 0 1 8 0v3" }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin", icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" }] : []),
  ];
  const manageOn = manage.some((i) => i.href !== "/host/new" && active(path, i.href)) || path.startsWith("/host/");
  const [mode, setMode] = useState(theme);
  const flipTheme = () => {
    const next = mode === "dark" ? "light" : "dark";
    setMode(next);
    document.documentElement.dataset.theme = next;
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  const tab = (on: boolean) => cx("relative px-3 py-2 text-[15px] font-medium transition-colors",
    on ? "text-ink after:absolute after:inset-x-3 after:-bottom-[13px] after:h-[2px] after:rounded-full after:bg-brand" : "text-ink-2 hover:text-ink");

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-nav/90 backdrop-blur">
      <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 md:px-6">
        <Link href="/" className="flex items-center gap-2 justify-self-start font-black tracking-tight">
          {/* same file as the intro ball, so the intro lands on it pixel for pixel */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pulse-ball.png" alt="" width={30} height={30} className="h-[30px] w-[30px]" data-pulse-logo />
          <span className="text-lg font-bold tracking-[0.08em]">PULSE</span>
        </Link>

        <nav className="hidden items-center md:flex" aria-label="Main">
          {MAIN.filter((i) => i.href !== "/me").map((i) => (
            <Link key={i.href} href={i.href} prefetch aria-current={active(path, i.href) ? "page" : undefined} className={tab(active(path, i.href))}>
              {i.label}
            </Link>
          ))}
          {manage.length > 0 && (
            <Menu label="Manage" align="left" button={(open) => (
              <span className={cx(tab(manageOn), "inline-flex items-center gap-1")}>
                Manage
                <svg viewBox="0 0 24 24" className={cx("h-4 w-4 transition-transform", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
              </span>
            )}>
              {manage.map((i) => (
                <Link key={i.href} href={i.href} role="menuitem" className={menuItem}>
                  <span className="text-ink-3"><Icon d={i.icon} /></span>{i.label}
                </Link>
              ))}
            </Menu>
          )}
        </nav>

        <div className="col-start-3 flex items-center gap-2 justify-self-end">
          {!signedIn && (
            <>
              <Link href="/login" className="rounded-[10px] bg-brand px-4 py-2 text-sm font-semibold text-brand-ink">Sign in</Link>
              <ThemeToggle initial={theme} />
            </>
          )}
          {playerId && <NotificationBell playerId={playerId} />}
          {signedIn && (
            <Menu label="Your account" button={(open) => (
              <span className={cx("grid h-9 w-9 place-items-center rounded-full bg-brand-soft text-[13px] font-bold tracking-wide text-ink transition hover:brightness-95",
                (open || active(path, "/me")) && "ring-2 ring-brand ring-offset-2 ring-offset-nav")}>
                {initials}
              </span>
            )}>
              <Link href="/me" role="menuitem" className={menuItem}><span className="text-ink-3"><Icon d={MAIN[3]!.icon} /></span>Your profile</Link>
              <Link href="/me/notifications" role="menuitem" className={menuItem}>
                <span className="text-ink-3"><Icon d="M15 17h5l-1.4-1.4a2 2 0 0 1-.6-1.4V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0" /></span>Notifications
              </Link>
              {/* on phones the Manage links live here, since there is no room for the menu bar */}
              {manage.length > 0 && <div className="my-1 border-t border-line md:hidden" />}
              {manage.map((i) => (
                <Link key={i.href} href={i.href} role="menuitem" className={cx(menuItem, "md:hidden")}>
                  <span className="text-ink-3"><Icon d={i.icon} /></span>{i.label}
                </Link>
              ))}
              <div className="my-1 border-t border-line" />
              <button type="button" role="menuitem" onClick={flipTheme} className={menuItem}>
                <span className="text-ink-3"><Icon d={mode === "dark" ? "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" : "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"} /></span>
                {mode === "dark" ? "Light mode" : "Dark mode"}
              </button>
              <form action="/auth/signout" method="post">
                <button type="submit" role="menuitem" className={cx(menuItem, "text-danger")}>
                  <span><Icon d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></span>Sign out
                </button>
              </form>
            </Menu>
          )}
        </div>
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
            <Link key={i.href} href={i.href} prefetch aria-current={on ? "page" : undefined}
              className={cx("flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold leading-tight",
                on ? "text-brand" : "text-ink-3")}>
              <Icon d={i.icon} />
              <span className="block max-w-full truncate">{i.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

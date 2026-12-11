"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

const KEY = "pulse-nav-depth";

function depth() {
  try { return Number(sessionStorage.getItem(KEY) ?? "0") || 0; } catch { return 0; }
}
function setDepth(n: number) {
  try { sessionStorage.setItem(KEY, String(Math.max(0, n))); } catch { /* storage blocked: fall back to the link */ }
}

/** Counts page changes inside the site, so a back link knows there's somewhere to go back to. */
export function NavDepthTracker() {
  const path = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setDepth(depth() + 1);
  }, [path]);
  useEffect(() => {
    const onPop = () => setDepth(depth() - 2);   // the path change after a back adds one again
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return null;
}

const noop = () => () => {};

/** Goes back to the page you came from. Opened directly (a shared link, a new tab), it goes to `href`. */
export function SmartBackLink({ href, label, className, icon }: { href: string; label: ReactNode; className: string; icon: ReactNode }) {
  const router = useRouter();
  const hasHistory = useSyncExternalStore(noop, () => depth() > 0, () => false);
  const [, force] = useState(0);
  return (
    <Link href={href} className={className}
      onClick={(e) => {
        if (depth() > 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
          e.preventDefault();
          router.back();
          force((x) => x + 1);
        }
      }}>
      {icon}<span className="truncate">{hasHistory ? "Back" : label}</span>
    </Link>
  );
}

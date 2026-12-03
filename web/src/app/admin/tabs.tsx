"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

const TABS = [
  ["/admin", "Overview"],
  ["/admin/tournaments", "Tournaments"],
  ["/admin/players", "Players"],
  ["/admin/claims", "Claims"],
  ["/admin/ratings", "Rating review"],
  ["/admin/hosts", "Hosts"],
  ["/admin/flags", "Sandbag flags"],
  ["/admin/settings", "Rating settings"],
  ["/admin/audit", "Audit log"],
] as const;

export function AdminTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="-mx-4 mb-6 overflow-x-auto px-4 lg:sticky lg:top-24 lg:mx-0 lg:mb-0 lg:self-start lg:overflow-visible lg:px-0">
      <p className="mb-3 hidden px-3 text-xs font-bold uppercase tracking-[0.08em] text-ink-3 lg:block">Admin</p>
      <ul className="flex w-max gap-1.5 lg:w-auto lg:flex-col lg:gap-0.5">
        {TABS.map(([href, label]) => {
          const on = href === "/admin" ? path === href : path.startsWith(href);
          return (
            <li key={href}>
              <Link href={href} aria-current={on ? "page" : undefined}
                className={cx("flex min-h-11 items-center whitespace-nowrap rounded-full border px-4 text-sm font-semibold lg:rounded-[10px] lg:border-0 lg:px-3 lg:text-[15px] lg:font-medium",
                  on ? "border-ink bg-ink text-bg lg:bg-surface-2 lg:text-ink" : "border-line text-ink-2 hover:text-ink lg:hover:bg-surface-2")}>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

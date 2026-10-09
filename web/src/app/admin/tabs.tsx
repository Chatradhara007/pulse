"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

const TABS = [
  ["/admin", "Overview"],
  ["/admin/tournaments", "Tournaments"],
  ["/admin/players", "Players"],
  ["/admin/hosts", "Hosts"],
  ["/admin/flags", "Flags"],
  ["/admin/settings", "Thresholds"],
  ["/admin/audit", "Audit log"],
] as const;

export function AdminTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="-mx-4 overflow-x-auto px-4">
      <div className="flex w-max gap-1.5">
        {TABS.map(([href, label]) => {
          const on = href === "/admin" ? path === href : path.startsWith(href);
          return (
            <Link key={href} href={href} aria-current={on ? "page" : undefined}
              className={cx("rounded-full px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap",
                on ? "bg-ink text-bg" : "border border-line bg-surface text-ink-2")}>
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

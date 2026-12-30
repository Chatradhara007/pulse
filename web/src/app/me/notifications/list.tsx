"use client";

import Link from "next/link";
import { useState } from "react";
import { cx } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";

export type NoticeItem = {
  id: number; kind: string; title: string; body: string; href: string;
  when: string; group: "Today" | "Yesterday" | "Earlier"; unread: boolean;
};

// one small icon and colour per kind, so the list scans at a glance
const ICON: Record<string, { d: string; tone: string }> = {
  partner:  { d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8", tone: "bg-brand-soft text-ink" },
  good:     { d: "M20 6 9 17l-5-5", tone: "bg-lv-beg-soft text-lv-beg" },
  wait:     { d: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", tone: "bg-warn-soft text-warn" },
  bad:      { d: "M18 6 6 18M6 6l12 12", tone: "bg-danger-soft text-danger" },
  announce: { d: "M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14", tone: "bg-lv-pro-soft text-lv-pro" },
  other:    { d: "M15 17h5l-1.4-1.4a2 2 0 0 1-.6-1.4V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0", tone: "bg-surface-2 text-ink-2" },
};
function iconFor(kind: string) {
  if (kind === "partner_request" || kind === "paired") return ICON.partner!;
  if (kind === "registration_confirmed" || kind === "waitlist_promoted" || kind === "match_report") return ICON.good!;
  if (kind === "registration_waitlisted") return ICON.wait!;
  if (kind === "partner_declined" || kind === "partner_unavailable" || kind === "partner_withdrew") return ICON.bad!;
  if (kind === "announcement") return ICON.announce!;
  return ICON.other!;
}

export function NotificationList({ initial }: { initial: NoticeItem[] }) {
  const [items, setItems] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function clear(ids: number[] | null) {
    const before = items;
    setItems(ids ? items.filter((n) => !ids.includes(n.id)) : []);   // feels instant
    setBusy(true);
    const { error } = await createClient().rpc("clear_notifications", ids ? { p_ids: ids } : {});
    setBusy(false);
    setConfirming(false);
    if (error) setItems(before);                                      // put them back if it failed
  }

  if (items.length === 0) {
    return (
      <div className="fade flex flex-col items-center rounded-2xl border border-dashed border-line bg-surface px-6 py-14 text-center">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-surface-2 text-ink-3" aria-hidden>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICON.other!.d} /></svg>
        </span>
        <p className="mt-4 text-base font-semibold">You&apos;re all caught up</p>
        <p className="mt-1 max-w-xs text-sm text-ink-2">Partner invites, registration updates and host announcements will show up here.</p>
        <Link href="/tournaments" className="mt-5 text-sm font-semibold text-ink underline underline-offset-4">Browse tournaments</Link>
      </div>
    );
  }

  const groups = (["Today", "Yesterday", "Earlier"] as const)
    .map((g) => ({ g, rows: items.filter((n) => n.group === g) }))
    .filter((x) => x.rows.length);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-2">{items.length} notification{items.length === 1 ? "" : "s"}</p>
        {confirming ? (
          <span className="pop flex items-center gap-2">
            <button type="button" onClick={() => setConfirming(false)} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-ink-2 hover:bg-surface-2">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void clear(null)}
              className="rounded-lg bg-danger px-3 py-1.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50">Clear all</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)}
            className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold text-ink hover:bg-surface-2">Clear all</button>
        )}
      </div>

      {groups.map(({ g, rows }) => (
        <section key={g} className="space-y-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-[0.14em] text-ink-3">{g}</h2>
          <ul className="space-y-2">
            {rows.map((n, i) => {
              const ic = iconFor(n.kind);
              return (
                <li key={n.id} style={{ "--i": i } as React.CSSProperties}
                  className={cx("rise group relative flex items-start gap-3 rounded-2xl border bg-surface p-4 transition hover:border-ink-3",
                    n.unread ? "border-brand/60 shadow-[inset_3px_0_0_var(--brand)]" : "border-line")}>
                  <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-full", ic.tone)} aria-hidden>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ic.d} /></svg>
                  </span>
                  <Link href={n.href} className="min-w-0 flex-1 after:absolute after:inset-0 after:rounded-2xl">
                    <span className="flex items-baseline gap-2">
                      <span className={cx("min-w-0 text-[15px] leading-snug", n.unread ? "font-bold" : "font-semibold")}>{n.title}</span>
                      {n.unread && <span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-ink">New</span>}
                    </span>
                    <span className="mt-0.5 block text-sm text-ink-2">{n.body}</span>
                    <span className="mt-1.5 block text-xs text-ink-3">{n.when}</span>
                  </Link>
                  <button type="button" onClick={() => void clear([n.id])} aria-label="Clear this notification"
                    className="relative z-10 -mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-3 transition hover:bg-surface-2 hover:text-ink md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d={ICON.bad!.d} /></svg>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

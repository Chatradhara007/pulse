"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { describeNotice, type NoticeRow } from "@/lib/notifications";

const POLL_MS = 60_000;   // fallback only: new ones arrive instantly over Realtime
const TOAST_MS = 7_000;

/**
 * The bell in the top bar. Updates the instant a notification is created (Realtime), and
 * also on focus, on page change and every minute as a fallback. Pops a card for new ones,
 * and marks a notification read once you open the page it points to.
 */
export function NotificationBell({ initial }: { initial: number }) {
  const path = usePathname();
  const [unread, setUnread] = useState(initial);
  const [toast, setToast] = useState<{ id: number; title: string; body: string; href: string } | null>(null);
  const busy = useRef(false);

  // newest notification id already seen (shown in a pop-up or present when the page loaded);
  // a pop-up only ever appears for an id newer than this, so the same one never pops twice
  const seenId = useRef<number | null>(null);

  const check = useCallback(async () => {
    if (busy.current || document.visibilityState === "hidden") return;
    busy.current = true;
    try {
      const sb = createClient();
      const { data, error } = await sb.from("notifications")
        .select("id, kind, data, created_at, read_at").is("read_at", null)
        .order("id", { ascending: false }).limit(50);
      if (error) return;
      let rows = (data ?? []) as NoticeRow[];

      // opening the page a notification points to counts as reading it
      const here = rows.filter((n) => describeNotice(n).href.split("#")[0] === location.pathname).map((n) => n.id);
      if (here.length) {
        const { error: markErr } = await sb.rpc("mark_notifications_read_ids", { p_ids: here });
        if (!markErr) rows = rows.filter((n) => !here.includes(n.id));
      }

      const newest = rows[0];
      if (seenId.current === null) {
        seenId.current = newest?.id ?? 0;            // first look: don't pop old ones
      } else if (newest && newest.id > seenId.current) {
        seenId.current = newest.id;
        if (!location.pathname.startsWith("/me/notifications")) setToast({ id: newest.id, ...describeNotice(newest) });
      }
      setUnread(rows.length);
    } finally {
      busy.current = false;
    }
  }, []);

  // server value changes after router.refresh() (e.g. once the list marks things read)
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) { setSeen(initial); setUnread(initial); }

  useEffect(() => { void check(); }, [path, check]);

  useEffect(() => {
    const id = setInterval(() => void check(), POLL_MS);
    const onFocus = () => void check();
    const onRead = () => { setUnread(0); setTimeout(() => void check(), 1500); };
    const sb = createClient();
    const channel = sb.channel("my-notifications")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => void check())
      .subscribe();
    window.addEventListener("focus", onFocus);
    window.addEventListener("pulse:notifications-read", onRead);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(id);
      void sb.removeChannel(channel);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pulse:notifications-read", onRead);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [check]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <>
      <Link href="/me/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-ink-2 hover:text-ink">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M15 17h5l-1.4-1.4a2 2 0 0 1-.6-1.4V11a6 6 0 1 0-12 0v3.2a2 2 0 0 1-.6 1.4L4 17h5m6 0a3 3 0 0 1-6 0" />
        </svg>
        {unread > 0 && (
          <span key={unread} className="pop absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-live px-1 text-[11px] font-bold text-white ring-2 ring-surface" aria-hidden>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </Link>

      {toast && (
        <div role="status" aria-live="polite"
          className="pop fixed right-4 top-20 z-50 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-4 shadow-lg">
          <div className="flex items-start gap-3">
            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-live" aria-hidden />
            <Link href={toast.href} onClick={() => { void createClient().rpc("mark_notifications_read_ids", { p_ids: [toast.id] }); setUnread((u) => Math.max(0, u - 1)); setToast(null); }} className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-ink">{toast.title}</p>
              <p className="mt-0.5 line-clamp-2 text-sm text-ink-2">{toast.body}</p>
              <p className="mt-2 text-sm font-semibold text-ink underline-offset-2 hover:underline">Open →</p>
            </Link>
            <button type="button" onClick={() => setToast(null)} aria-label="Dismiss"
              className="-mr-1 -mt-1 grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink">
              ✕
            </button>
          </div>
        </div>
      )}
    </>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { describeNotice, type NoticeRow } from "@/lib/notifications";
import { createClient } from "@/lib/supabase/client";

const MAX_SHOWN = 20;

/** Bell icon, badge, dropdown — backed by public.notifications (realtime) and
 *  the same copy/links as /me/notifications. A partner_request row keeps its
 *  own Accept/Decline right here; everything else is a link + mark-as-read. */
export function NotificationBell({ playerId }: { playerId: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NoticeRow[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  async function load() {
    const { data } = await createClient().from("notifications")
      .select("id, kind, data, created_at, read_at")
      .order("created_at", { ascending: false }).limit(MAX_SHOWN);
    setRows((data ?? []) as unknown as NoticeRow[]);
  }

  useEffect(() => {
    void load();
    const supabase = createClient();
    const channel = supabase
      .channel(`notifications:${playerId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `player_id=eq.${playerId}` }, () => void load())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `player_id=eq.${playerId}` }, () => void load())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  async function markRead(ids: number[]) {
    setRows((prev) => prev?.map((r) => (ids.includes(r.id) ? { ...r, read_at: r.read_at ?? new Date().toISOString() } : r)) ?? prev);
    await createClient().rpc("mark_notifications_read_ids", { p_ids: ids });
  }

  async function respond(n: NoticeRow, accept: boolean) {
    const requestId = n.data?.request_id;
    if (!requestId) return;
    setBusy(n.id);
    setErr(null);
    const { error } = await createClient().rpc("respond_partner_request", { p_request: requestId, p_accept: accept });
    setBusy(null);
    if (error) { setErr(error.message); return; }
    void markRead([n.id]);
    void load();
  }

  const unread = rows?.filter((r) => !r.read_at) ?? [];
  const count = unread.length;

  return (
    <div className="relative" ref={boxRef}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Notifications" aria-expanded={open}
        className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-ink-2 hover:text-ink">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M6 10a6 6 0 1 1 12 0c0 3.2 1 4.7 1.6 5.4a.6.6 0 0 1-.4 1H4.8a.6.6 0 0 1-.4-1C5 14.7 6 13.2 6 10Z" />
          <path d="M10 18.5a2 2 0 0 0 4 0" />
        </svg>
        {count > 0 && (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-live px-1 text-[10px] font-bold text-white">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-40 w-80 max-w-[90vw] rounded-2xl border border-line bg-surface shadow-lg">
          <div className="max-h-[70vh] overflow-y-auto p-2">
            {err && <p className="px-2 py-1.5 text-xs text-danger">{err}</p>}
            {rows === null ? (
              <p className="px-3 py-6 text-center text-sm text-ink-3">Loading…</p>
            ) : !rows.length ? (
              <p className="px-3 py-6 text-center text-sm text-ink-3">No notifications yet.</p>
            ) : (
              <div className="space-y-1">
                {rows.map((n) => {
                  const d = describeNotice(n);
                  const isRequest = n.kind === "partner_request" && !n.read_at;
                  return (
                    <div key={n.id} className={cx("rounded-xl p-2.5", !n.read_at && "bg-brand-soft/40")}>
                      {isRequest ? (
                        <>
                          <p className="text-[13px] leading-snug"><b>{d.title}</b></p>
                          <p className="text-[12px] text-ink-2">{d.body}</p>
                          <div className="mt-2 flex gap-1.5">
                            <button type="button" onClick={() => respond(n, true)} disabled={busy === n.id}
                              className="flex-1 rounded-lg bg-brand px-2 py-1.5 text-xs font-bold text-brand-ink disabled:opacity-60">
                              {busy === n.id ? "…" : "Accept"}
                            </button>
                            <button type="button" onClick={() => respond(n, false)} disabled={busy === n.id}
                              className="flex-1 rounded-lg border border-line px-2 py-1.5 text-xs font-bold text-ink-2 disabled:opacity-60">
                              {busy === n.id ? "…" : "Decline"}
                            </button>
                          </div>
                        </>
                      ) : (
                        <Link href={d.href} onClick={() => { setOpen(false); if (!n.read_at) void markRead([n.id]); }}
                          className={cx("block text-[13px] leading-snug hover:underline", n.read_at ? "text-ink-2" : "text-ink")}>
                          <span className={n.read_at ? "" : "font-bold"}>{d.title}</span>
                          <span className="block text-[12px] text-ink-3">{d.body}</span>
                        </Link>
                      )}
                    </div>
                  );
                })}
                <Link href="/me/notifications" onClick={() => setOpen(false)}
                  className="mt-1 block rounded-xl px-2.5 py-2 text-center text-[12px] font-semibold text-ink-3 hover:bg-surface-2 hover:text-ink">
                  See all
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

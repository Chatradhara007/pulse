"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { categoryLabel, fmtDate, type Division, type Level } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

type Pending = {
  id: string; expires_at: string;
  players: { full_name: string } | null;
  tournaments: { id: string; name: string } | null;
  tournament_categories: { division: Division; level: Level } | null;
};
type Resolved = {
  id: string; status: "accepted" | "declined"; responded_at: string;
  players: { full_name: string } | null;
  tournaments: { id: string; name: string } | null;
};

const RECENT_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Bell icon, badge, dropdown. Pending partner requests can be accepted or
 *  declined right here; recently resolved ones (last 48h) are a quick FYI —
 *  the same flow /me already has, just visible from anywhere on the site. */
export function NotificationBell({ playerId }: { playerId: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<Pending[] | null>(null);
  const [resolved, setResolved] = useState<Resolved[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  async function load() {
    const supabase = createClient();
    const cutoff = new Date(Date.now() - RECENT_WINDOW_MS).toISOString();
    const [inc, out] = await Promise.all([
      supabase.from("partner_requests")
        .select("id, expires_at, players!partner_requests_from_player_fkey(full_name), tournaments(id, name), tournament_categories(division, level)")
        .eq("to_player", playerId).eq("status", "pending").gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }),
      supabase.from("partner_requests")
        .select("id, status, responded_at, players!partner_requests_to_player_fkey(full_name), tournaments(id, name)")
        .eq("from_player", playerId).in("status", ["accepted", "declined"]).gt("responded_at", cutoff)
        .order("responded_at", { ascending: false }),
    ]);
    setPending((inc.data ?? []) as unknown as Pending[]);
    setResolved((out.data ?? []) as unknown as Resolved[]);
  }

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    setErr(null);
    const { error } = await createClient().rpc("respond_partner_request", { p_request: id, p_accept: accept });
    setBusy(null);
    if (error) { setErr(error.message); return; }
    void load();
  }

  const count = pending?.length ?? 0;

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
            {pending === null ? (
              <p className="px-3 py-6 text-center text-sm text-ink-3">Loading…</p>
            ) : !count && !resolved?.length ? (
              <p className="px-3 py-6 text-center text-sm text-ink-3">No notifications yet.</p>
            ) : (
              <>
                {count > 0 && (
                  <div className="space-y-1.5">
                    <p className="px-2 pt-1 text-[11px] font-bold uppercase tracking-wide text-ink-3">Needs you</p>
                    {pending!.map((p) => (
                      <div key={p.id} className="rounded-xl border border-line p-2.5">
                        <p className="text-[13px] leading-snug">
                          <b>{p.players?.full_name}</b> wants to play{" "}
                          {p.tournament_categories && <b>{categoryLabel(p.tournament_categories.division, p.tournament_categories.level)}</b>}{" "}
                          with you{p.tournaments ? ` at ${p.tournaments.name}` : ""}.
                        </p>
                        <div className="mt-2 flex gap-1.5">
                          <button type="button" onClick={() => respond(p.id, true)} disabled={busy === p.id}
                            className="flex-1 rounded-lg bg-brand px-2 py-1.5 text-xs font-bold text-brand-ink disabled:opacity-60">
                            {busy === p.id ? "…" : "Accept"}
                          </button>
                          <button type="button" onClick={() => respond(p.id, false)} disabled={busy === p.id}
                            className="flex-1 rounded-lg border border-line px-2 py-1.5 text-xs font-bold text-ink-2 disabled:opacity-60">
                            {busy === p.id ? "…" : "Decline"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!!resolved?.length && (
                  <div className="mt-2 space-y-1">
                    <p className="px-2 pt-1 text-[11px] font-bold uppercase tracking-wide text-ink-3">Recent</p>
                    {resolved.map((r) => (
                      <Link key={r.id} href={r.tournaments ? `/tournaments/${r.tournaments.id}` : "/me"}
                        onClick={() => setOpen(false)}
                        className={cx("block rounded-xl px-2.5 py-2 text-[13px] hover:bg-surface-2",
                          r.status === "accepted" ? "text-ink" : "text-ink-2")}>
                        <b>{r.players?.full_name}</b> {r.status === "accepted" ? "accepted" : "declined"} your partner request
                        {r.tournaments ? ` for ${r.tournaments.name}` : ""}.
                        <span className="block text-[11px] text-ink-3">{fmtDate(r.responded_at)}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

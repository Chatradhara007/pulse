"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { MatchRow, ScorePush } from "@/lib/queries";

export type LiveScope =
  | { kind: "live" }                       // every live match (home page)
  | { kind: "tournament"; id: string }     // all matches of one event
  | { kind: "match"; id: string };         // one match

const topicOf = (s: LiveScope) => (s.kind === "live" ? "live" : `${s.kind}:${s.id}`);
const urlOf = (s: LiveScope) =>
  s.kind === "live" ? "/api/matches?status=live"
    : s.kind === "tournament" ? `/api/tournaments/${s.id}/matches` : `/api/matches/${s.id}`;

const POLL_MS = 5000;
/** The cached endpoint can be up to ~2 s old, so a match that has just been
 *  created may not be in the first re-read. Look again a couple of times. */
const MISSING_RETRY_MS = [3000, 8000];

/**
 * Matches that stay current without hammering the database.
 *
 * The database PUSHES each new score (Realtime Broadcast); this hook applies
 * it to the rows in memory, so a point scored with 4,000 people watching costs
 * one small message, not 4,000 queries. It only re-reads (from a CDN-cached
 * endpoint) when a match appears or disappears or a team changes. If the live
 * connection drops, it falls back to refreshing every 5 s until it's back.
 */
export function useLiveMatches(initial: MatchRow[], scope: LiveScope) {
  // server data wins whenever the page re-renders with a fresh snapshot
  const [state, setState] = useState<{ base: MatchRow[]; rows: MatchRow[] }>({ base: initial, rows: initial });
  const rows = state.base === initial ? state.rows : initial;
  const base = useRef(initial);
  useEffect(() => { base.current = initial; }, [initial]);
  const [connected, setConnected] = useState(false);
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = topicOf(scope);

  useEffect(() => {
    const supabase = createClient();
    let alive = true;

    // ids we've been told about but haven't seen in a re-read yet
    const missing = new Map<string, number>();     // id -> retries used
    const retryTimers = new Set<ReturnType<typeof setTimeout>>();

    const refetch = () => {
      if (refetchTimer.current) clearTimeout(refetchTimer.current);
      refetchTimer.current = setTimeout(async () => {
        try {
          const res = await fetch(urlOf(scope), { cache: "no-store" });
          if (!res.ok || !alive) return;
          const data = (await res.json()) as MatchRow[];
          // never step back: the cached copy can be a moment older than a push we already applied
          setState((prev) => {
            const cur = prev.base === base.current ? prev.rows : base.current;
            const have = new Map<string, MatchRow>(cur.map((m) => [m.id, m] as [string, MatchRow]));
            return { base: base.current, rows: data.map((m) => { const o = have.get(m.id); return o && o.version > m.version ? o : m; }) };
          });
          const have = new Set(data.map((m) => m.id));
          let again: number | null = null;
          for (const [id, tries] of missing) {
            if (have.has(id)) { missing.delete(id); continue; }
            if (tries >= MISSING_RETRY_MS.length) { missing.delete(id); continue; }  // gone, or not ours
            missing.set(id, tries + 1);
            again = Math.min(again ?? Infinity, MISSING_RETRY_MS[tries]!);
          }
          if (again !== null && alive) {
            const t = setTimeout(() => { retryTimers.delete(t); refetch(); }, again);
            retryTimers.add(t);
          }
        } catch { /* offline: the next poll or push will catch up */ }
      }, 400);
    };

    const apply = (p: ScorePush) => {
      setState((prev) => {
        const cur = prev.base === base.current ? prev.rows : base.current;
        const i = cur.findIndex((m) => m.id === p.id);
        if (p.op === "DELETE") return { base: base.current, rows: cur.filter((m) => m.id !== p.id) };
        if (i < 0) {
          // a match we don't have yet (new draw match, or just went live): fetch names etc.
          if (!missing.has(p.id)) missing.set(p.id, 0);
          refetch();
          return prev;
        }
        const m = cur[i]!;
        if (p.version < m.version) return prev;                       // late, out-of-order message
        const teamChanged = [m.a1p?.id, m.a2p?.id, m.b1p?.id, m.b2p?.id].join() !== (p.players ?? []).join();
        if (teamChanged) refetch();
        const next: MatchRow = {
          ...m, status: p.status, sets: p.sets, games_a: p.games_a, games_b: p.games_b, live_state: p.live_state,
          version: p.version, result: p.result, winner: p.winner, court: p.court, round_label: p.round_label,
          scheduled_at: p.scheduled_at, video_url: p.video_url,
        };
        let rowsNext = cur.slice();
        rowsNext[i] = next;
        if (scope.kind === "live" && p.status !== "live") rowsNext = rowsNext.filter((x) => x.id !== p.id);
        return { base: base.current, rows: rowsNext };
      });
    };

    // Private channel: only the database can publish on it, so nobody can push
    // a fake score to viewers. Signed-out visitors listen with the anon key.
    const channel = supabase
      .channel(key, { config: { private: true } })
      .on("broadcast", { event: "score" }, ({ payload }) => apply(payload as ScorePush));
    void supabase.realtime.setAuth().finally(() => {
      if (!alive) return;
      channel.subscribe((status) => {
        if (!alive) return;
        const ok = status === "SUBSCRIBED";
        setConnected(ok);
        if (ok) refetch();                  // catch up on anything missed while disconnected
      });
    });

    // Safety net: re-read every 5 s while the live connection is down, and every
    // 10 s even when it's up (cheap: the endpoint is CDN-cached), so a missed or
    // blocked push can never leave a screen stuck on an old score.
    let ticks = 0;
    const poll = setInterval(() => { ticks++; if (!channelOk(channel) || ticks % 2 === 0) refetch(); }, POLL_MS);

    return () => {
      alive = false;
      clearInterval(poll);
      if (refetchTimer.current) clearTimeout(refetchTimer.current);
      for (const t of retryTimers) clearTimeout(t);
      supabase.removeChannel(channel);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return { rows, connected };
}

function channelOk(ch: { state?: string }) {
  return ch.state === "joined";
}

"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, cx, LiveBadge, Notice, Pill } from "@/components/ui";
import {
  type PbLive, type PbSystem, liveInit, pbGamesWon, pbLabel, pbNeed, pbRules, rally, scoreCall, switchAt, systemLabel,
} from "@/lib/pickleball";
import { type MatchRow, RESULT_LABEL, sideName } from "@/lib/queries";
import { createClient } from "@/lib/supabase/client";
import { useLiveMatches } from "@/lib/use-live-matches";
import { CourtPicker } from "./console";

type Op = { type: string; side?: "a" | "b"; confirm_other?: boolean };
type Queued = { clientId: string; op: Op; baseVersion: number };
type LastChange = { kind: string; by: string | null; device_id: string | null; at: string } | null;
const KIND_LABEL: Record<string, string> = {
  rally: "a rally", timeout: "a timeout", serve: "the first server", start: "the start", finish: "finishing",
  reopen: "reopening", set_score: "a score correction", walkover: "the walkover", retired: "the retirement", cancelled: "the cancellation",
};

function deviceId() {
  try {
    let d = localStorage.getItem("pulse.device");
    if (!d) { d = crypto.randomUUID(); localStorage.setItem("pulse.device", d); }
    return d;
  } catch { return crypto.randomUUID(); }
}

/** Pickleball and badminton scorer: tap the side that WON THE RALLY. The serve, server number,
 *  side-outs, game ends and the score call all follow from that. */
export function PbConsole({ initial, locked, canResult, system, singles = false, courts = [] }: {
  initial: MatchRow; locked: boolean; canResult: boolean; system: PbSystem; singles?: boolean;
  courts?: string[];                     // the event's courts, for "which court is this on?"
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { rows } = useLiveMatches([initial], { kind: "match", id: initial.id });
  type Confirmed = Pick<MatchRow, "status" | "sets" | "live_state" | "version" | "result" | "winner">;
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const pushed = rows[0] ?? initial;
  const server: MatchRow = confirmed && confirmed.version > pushed.version ? { ...pushed, ...confirmed } : pushed;
  const keep = (data: unknown) => {
    const d = data as Confirmed | null;
    if (d && typeof d.version === "number") setConfirmed((c) => (!c || d.version >= c.version ? d : c));
  };
  const scoring = server.scoring ?? server.tournament_categories?.scoring ?? "pb_bo3_11";
  const r = pbRules(scoring);
  const bd = r.sport === "badminton";
  const qKey = `pulse.queue.${initial.id}`;

  const [queue, setQueue] = useState<Queued[]>(() => {
    try { return JSON.parse(localStorage.getItem(qKey) ?? "[]") as Queued[]; } catch { return []; }
  });
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [online, setOnline] = useState(true);
  const dev = useRef("");
  useEffect(() => { dev.current = deviceId(); }, []);
  useEffect(() => { try { localStorage.setItem(qKey, JSON.stringify(queue)); } catch { /* private mode */ } }, [queue, qKey]);

  // server state + taps not yet confirmed, run through the same rules as the database
  const view = useMemo(() => {
    let sets = server.sets.map((s) => [...s] as [number, number]);
    let live = (server.live_state ?? {}) as PbLive;
    let status = server.status;
    for (const { op } of queue) {
      if (op.type === "start") {
        status = "live";
        if (!sets.length) sets = [[0, 0]];
        if (!live.serving) live = liveInit(r, system, op.side ?? "a", [], singles);
      } else if (op.type === "rally" && op.side) {
        const nx = rally(r, system, sets, live, op.side);
        if (nx) { sets = nx.sets; live = nx.live; status = "live"; }
      } else if (op.type === "timeout" && op.side && live.timeouts) {
        live = { ...live, timeouts: { ...live.timeouts, [op.side]: Math.max(0, live.timeouts[op.side] - 1) } };
      } else if (op.type === "serve" && op.side) {
        const idx = Math.max(0, sets.length - 1);
        live = liveInit(r, system, op.side, (live.firsts ?? []).slice(0, idx), singles);
      }
    }
    return { sets, live, status };
  }, [server, queue, r, system, singles]);

  const flush = useCallback(async () => {
    if (sending) return;
    setSending(true);
    try {
      const q = [...queue];
      for (const item of q) {
        const { data, error } = await supabase.rpc("apply_score", {
          p_match: initial.id, p_client_id: item.clientId,
          p_op: { ...item.op, device_id: dev.current, expected_version: item.baseVersion },
        });
        if (error) {
          if (/fetch|network|Failed/i.test(error.message)) { setOnline(false); break; }
          setErr(error.code === "PT409" ? "Another device updated this score. Showing the latest score; check it and tap again." : error.message);
          setQueue([]);
          break;
        }
        keep(data);
        setOnline(true);
        setQueue((cur) => cur.filter((x) => x.clientId !== item.clientId));
      }
    } finally { setSending(false); }
  }, [queue, sending, supabase, initial.id]);

  useEffect(() => {
    if (!queue.length || sending) return;
    const h = setTimeout(() => void flush(), 0);
    return () => clearTimeout(h);
  }, [queue, sending, flush]);
  useEffect(() => {
    const up = () => { setOnline(true); void flush(); };
    window.addEventListener("online", up);
    const iv = setInterval(() => { if (queue.length) void flush(); }, 4000);
    return () => { window.removeEventListener("online", up); clearInterval(iv); };
  }, [flush, queue.length]);

  function tap(op: Op) {
    setErr(null);
    try { navigator.vibrate?.(15); } catch { /* not supported */ }
    setQueue((q) => [...q, { clientId: crypto.randomUUID(), op, baseVersion: q.length ? q[0]!.baseVersion : server.version }]);
  }

  const [last, setLast] = useState<LastChange>(null);
  useEffect(() => {
    let alive = true;
    void supabase.rpc("last_score_change", { p_match: initial.id }).then(({ data }) => { if (alive) setLast((data as LastChange) ?? null); });
    return () => { alive = false; };
  }, [supabase, initial.id, server.version]);
  const lastIsMine = !last || last.device_id === dev.current;

  async function direct(op: Op, confirm?: string) {
    if (confirm && !window.confirm(confirm)) return;
    if (queue.length) { setErr("Wait until all taps are sent."); return; }
    setErr(null);
    const { data, error } = await supabase.rpc("apply_score", {
      p_match: initial.id, p_client_id: crypto.randomUUID(),
      p_op: { ...op, device_id: dev.current, expected_version: server.version },
    });
    if (!error) keep(data);
    if (error?.code === "PT412" && op.type === "undo" && !op.confirm_other) {
      if (window.confirm(error.message)) return direct({ ...op, confirm_other: true });
      return;
    }
    if (error) setErr(error.code === "PT409" ? "Another device updated this score. Check the latest and try again." : error.message);
    else router.refresh();
  }

  async function result(kind: "walkover" | "retired" | "cancelled") {
    let w: "a" | "b" | null = null;
    if (kind !== "cancelled") {
      const ans = window.prompt(`${kind === "walkover" ? "Walkover" : "Retirement"}: which team WINS? Type A or B`);
      if (!ans || !["a", "b"].includes(ans.trim().toLowerCase())) return;
      w = ans.trim().toLowerCase() as "a" | "b";
    }
    const reason = window.prompt(kind === "retired" ? "Reason (the score at retirement is kept, but not in point difference):" : "Reason (kept in the log):");
    if (!reason || reason.trim().length < 3) return;
    const { error } = await supabase.rpc("set_match_result", { p_match: initial.id, p_result: kind, p_winner: w as "a", p_reason: reason.trim() });
    if (error) setErr(error.message); else router.refresh();
  }

  const teams: [string, string] = [sideName(server, "a"), sideName(server, "b")];
  const short = (t: string) => t.split(" & ").map((n) => n.split(" ")[0]).join(" & ");
  const sets = view.sets;
  const live = view.live;
  const idx = Math.max(0, sets.length - 1);
  const cur = sets.length ? sets[idx]! : [0, 0];
  const [wa, wb] = pbGamesWon(r, sets);
  const decided = Math.max(wa, wb) >= pbNeed(r);
  const done = view.status === "final";
  const isLive = view.status === "live";
  const disabled = locked || server.status === "voided";
  const fresh = cur[0] + cur[1] === 0;
  const serving = live.serving;
  const hi = Math.max(cur[0], cur[1]), lo = Math.min(cur[0], cur[1]);
  const mid = switchAt(r.points);
  const deciding = idx === r.best_of - 1;
  const banner = decided && !done ? `${short(teams[wa > wb ? 0 : 1])} win the match. Tap Finish to record it.`
    : isLive && fresh && idx > 0 ? `New game: switch ends · 2-minute ${bd ? "interval" : "break"} · ${short(teams[serving === "b" ? 1 : 0])} serve first`
    : isLive && deciding && hi === mid && lo < mid ? `Switch ends: midpoint of the deciding game${bd ? " · 60-second interval" : ""}`
    : isLive && bd && hi === mid && lo < mid ? "Interval: 60 seconds (a side reached " + mid + ")"
    : null;
  const [more, setMore] = useState(false);

  // court check, as in the padel scorer: another live match on this court means
  // "which court is this really on?"; any time, "Change court" moves the match
  const [otherLive, setOtherLive] = useState<{ id: string; court: string; who: string }[]>([]);
  const [picking, setPicking] = useState(false);
  const [moving, setMoving] = useState(false);
  const loadOtherLive = useCallback(async () => {
    const { data } = await supabase.from("matches")
      .select("id, court, a1p:players!matches_a1_fkey(full_name), a2p:players!matches_a2_fkey(full_name), b1p:players!matches_b1_fkey(full_name), b2p:players!matches_b2_fkey(full_name)")
      .eq("tournament_id", initial.tournament_id).eq("status", "live").neq("id", initial.id);
    type R = { id: string; court: string; a1p: { full_name: string }; a2p: { full_name: string } | null; b1p: { full_name: string }; b2p: { full_name: string } | null };
    const first = (n: string) => n.split(" ")[0];
    setOtherLive(((data ?? []) as unknown as R[]).map((x) => ({
      id: x.id, court: x.court,
      who: `${first(x.a1p.full_name)}${x.a2p ? ` & ${first(x.a2p.full_name)}` : ""} v ${first(x.b1p.full_name)}${x.b2p ? ` & ${first(x.b2p.full_name)}` : ""}`,
    })));
  }, [supabase, initial.tournament_id, initial.id]);
  useEffect(() => {
    void loadOtherLive();
    const iv = setInterval(() => void loadOtherLive(), 15000);
    return () => clearInterval(iv);
  }, [loadOtherLive]);
  const clash = !done && server.status !== "voided" ? otherLive.find((x) => x.court && x.court === server.court) : undefined;
  const courtList = [...new Set([...courts, ...(server.court ? [server.court] : []), ...otherLive.map((x) => x.court).filter(Boolean)])];
  async function moveTo(c: string) {
    setErr(null); setMoving(true);
    const { error } = await supabase.rpc("move_match_court", { p_match: initial.id, p_court: c });
    setMoving(false);
    if (error) { setErr(error.message); void loadOtherLive(); return; }
    setPicking(false);
    await loadOtherLive();
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {err && <Notice tone="danger">{err}</Notice>}
      {locked && <Notice tone="warn">{canResult ? "Results are locked." : "Scoring isn't open for this match."}</Notice>}
      {queue.length > 0 && !online && <Notice tone="warn">No signal: {queue.length} tap(s) saved on this phone. They&apos;ll be sent automatically.</Notice>}

      <Card className="space-y-1 p-5 text-center">
        <div className="mb-1 flex items-center justify-between text-xs text-ink-3">
          <span className="rounded-full bg-lv-pro-soft px-2 py-0.5 font-bold text-lv-pro">{bd ? "Badminton" : "Pickleball"}</span>
          {isLive ? <LiveBadge /> : <Pill tone={done ? "brand" : "neutral"}>{done ? (RESULT_LABEL[server.result] ?? "Final") : server.status === "voided" ? "Voided" : "Not started"}</Pill>}
        </div>
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-2">
          {done ? "Final" : system === "rally" || singles ? "Call · server – receiver" : "Call · serving – receiving – server"}
        </p>
        <p className="score text-7xl font-bold leading-none text-brand" aria-live="polite">
          {done || !isLive ? (sets.map((s) => s.join("-")).join(" · ") || "–") : scoreCall(system, sets, live)}
        </p>
        {isLive && !decided && serving && (
          <p className="text-sm text-ink-2">
            {short(teams[serving === "a" ? 0 : 1])} serving{system === "sideout" && !singles ? ` · server ${live.server ?? 2}` : ""}
            {system === "sideout" && !singles && fresh && live.server === 2 ? " (first serve of the game: one server only)" : ""}
            {(singles || bd) && ` · from the ${(serving === "a" ? cur[0] : cur[1]) % 2 === 0 ? "right" : "left"}`}
          </p>
        )}
        <p className="pt-1 text-xs text-ink-3">{bd ? pbLabel(scoring) : `${systemLabel(system)} · ${pbLabel(scoring)}`}</p>
      </Card>

      {banner && <Notice tone={decided ? "brand" : "warn"}>{banner}</Notice>}

      {!disabled && !done && (clash || picking) && courtList.length > 0 && (
        <CourtPicker current={server.court} courts={courtList} otherLive={otherLive} clash={clash} live={isLive} moving={moving}
          onPick={(c) => void moveTo(c)} onCancel={clash ? undefined : () => setPicking(false)} />
      )}

      {!done && !disabled && (
        <>
          {!isLive ? (clash ? null :
            <Card className="space-y-3 p-4">
              <p className="font-semibold">Who serves first?</p>
              <div className="grid grid-cols-2 gap-2">
                {(["a", "b"] as const).map((sd, i) => (
                  <Button key={sd} variant="secondary" className="min-h-14" onClick={() => tap({ type: "start", side: sd })}>{short(teams[i]!)}</Button>
                ))}
              </div>
            </Card>
          ) : decided ? (
            <Button className="min-h-16 w-full text-lg" onClick={() => void direct({ type: "finish" }, "Finish this match and record the result?")}>Match over · Finish</Button>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                {(["a", "b"] as const).map((sd, i) => {
                  const on = serving === sd;
                  return (
                    <button key={sd} type="button" onClick={() => tap({ type: "rally", side: sd })} aria-label={`${teams[i]} won the rally`}
                      className={cx("min-h-48 rounded-3xl border-2 px-3 py-4 transition active:scale-[0.97]",
                        on ? "border-brand/70 bg-brand-soft" : "border-line bg-surface-2")}>
                      <span className="score block text-6xl font-bold leading-none">{cur[i]}</span>
                      <span className="mt-2 block truncate text-[15px] font-semibold">{short(teams[i]!)}</span>
                      <span className={cx("mt-1 block text-[11px] font-bold uppercase tracking-[0.06em]", on ? "text-brand" : "text-ink-3")}>
                        {on ? (system === "sideout" && !singles ? `Serving · ${live.server ?? 2}` : "Serving") : "Receiving"} · games {i ? wb : wa}
                      </span>
                      <span className="mt-2 block text-xs text-ink-3">Tap if they won the rally</span>
                    </button>
                  );
                })}
              </div>
              {fresh && (
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <span className="text-ink-3">First server this game:</span>
                  {(["a", "b"] as const).map((sd, i) => (
                    <button key={sd} type="button" onClick={() => tap({ type: "serve", side: sd })}
                      className={cx("rounded-lg px-2.5 py-1.5 font-semibold", serving === sd ? "bg-brand text-brand-ink" : "bg-surface-2")}>{short(teams[i]!)}</button>
                  ))}
                </div>
              )}
            </>
          )}

          {isLive && (
            <div className="flex justify-center">
              <button type="button" disabled={!last} onClick={() => void direct({ type: "undo" })}
                className="rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-semibold disabled:opacity-40">
                ↶ {lastIsMine ? "Undo last rally" : `Undo (${last?.by ?? "other device"})`}
              </button>
            </div>
          )}
          {isLive && !bd && (
            <div className="grid grid-cols-2 gap-2">
              {(["a", "b"] as const).map((sd, i) => (
                <button key={sd} type="button" disabled={!live.timeouts || live.timeouts[sd] <= 0 || decided}
                  onClick={() => tap({ type: "timeout", side: sd })}
                  className="min-h-11 rounded-xl border border-line text-xs font-semibold disabled:opacity-40">
                  Timeout {short(teams[i]!).split(" ")[0]} · {live.timeouts?.[sd] ?? 0} left
                </button>
              ))}
            </div>
          )}

          {sets.length > 1 || (sets.length === 1 && done) ? (
            <Card className="space-y-1.5 p-4 text-sm">
              <p className="text-xs font-bold uppercase tracking-[0.06em] text-ink-3">Games</p>
              {sets.map((g, i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="w-16 text-ink-2">Game {i + 1}</span>
                  <span className="score flex-1 text-xl font-bold">{g[0]}–{g[1]}</span>
                  <span className="text-xs text-ink-3">{live.firsts?.[i] ? `${short(teams[live.firsts[i] === "a" ? 0 : 1])} served first` : ""}</span>
                </div>
              ))}
            </Card>
          ) : null}

          <div className="text-center">
            <button type="button" className="text-xs font-semibold text-ink-3" onClick={() => setMore(!more)}>{more ? "Hide options" : "More options"}</button>
          </div>
          {more && (
            <Card className="space-y-3 p-3 text-sm">
              {courtList.length > 0 && (
                <Button variant="secondary" className="w-full" onClick={() => { setMore(false); void loadOtherLive(); setPicking(true); }}>
                  Change court{server.court ? ` (now ${server.court})` : ""}
                </Button>
              )}
              <Button variant="danger" className="w-full" onClick={() => void direct({ type: "finish" }, "Finish this match with the current score?")}>Finish match now</Button>
              {canResult && (
                <div className="flex flex-wrap justify-center gap-3 text-xs">
                  <button type="button" className="font-semibold text-ink-2" onClick={() => void result("retired")}>Record retirement</button>
                  <button type="button" className="font-semibold text-ink-2" onClick={() => void result("walkover")}>Record walkover</button>
                  <button type="button" className="font-semibold text-ink-2" onClick={() => void result("cancelled")}>Not played</button>
                </div>
              )}
              <p className="text-center text-xs text-ink-3">No-show after the 10-minute grace period: record a walkover, not {r.points}-0.</p>
            </Card>
          )}
        </>
      )}

      {done && !disabled && (
        <Button variant="secondary" className="w-full" onClick={() => void direct({ type: "reopen" }, "Reopen to correct the score?")}>Reopen to correct the score</Button>
      )}
    </div>
  );
}

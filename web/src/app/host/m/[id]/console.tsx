"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, cx, inputCls, LiveBadge, Notice, Pill } from "@/components/ui";
import { type MatchRow, RESULT_LABEL, type Scoring, sideName } from "@/lib/queries";
import { rulesOf, setComplete, setsToWin, setsWon, scoringLabel } from "@/lib/scoring";
import { createClient } from "@/lib/supabase/client";
import { useLiveMatches } from "@/lib/use-live-matches";

const LADDER = ["0", "15", "30", "40"];

/** What one tap for `side` does, given the current game score.
 *  Normal games: 0 → 15 → 30 → 40 → (deuce) AD → game. Tie-breaks and super
 *  tie-breaks count 1, 2, 3… Returns the op to send (one tap = one undo step). */
function pointOp(scoring: Scoring, sets: [number, number][], pts: string, side: "a" | "b"): Op {
  const r = rulesOf(scoring);
  let idx = Math.max(0, sets.length - 1);
  let [ga, gb] = sets.length ? sets[idx]! : [0, 0];
  if (sets.length && setComplete(scoring, idx, ga, gb)) { idx++; ga = 0; gb = 0; }  // the next game opens a new set
  if (r.sets > 1 && idx === r.sets - 1 && r.decider === "super") return { type: "game", side };   // the set IS the tie-break
  const [x0, y0] = pts.split("-");
  const [mine, theirs] = side === "a" ? [x0 ?? "0", y0 ?? "0"] : [y0 ?? "0", x0 ?? "0"];
  const pack = (m: string, t: string): Op => ({ type: "points", points: side === "a" ? `${m}-${t}` : `${t}-${m}` });
  if (!r.timed && r.tiebreak && ga === r.tb_at && gb === r.tb_at) {               // tie-break: 1, 2, 3…
    const m = (Number(mine) || 0) + 1, t = Number(theirs) || 0;
    // win at the target by 2; with a golden point, level one short of the target (6-6) means next point wins
    const won = m >= r.tb_points && (m - t >= 2 || (!!r.tb_golden && t >= r.tb_points - 1));
    return won ? { type: "game", side } : pack(String(m), String(t));
  }
  if (mine === "AD") return { type: "game", side };
  if (theirs === "AD") return pack("40", "40");                                    // back to deuce
  if (mine === "40") return theirs === "40" ? pack("AD", "40") : { type: "game", side };
  return pack(LADDER[Math.min(3, LADDER.indexOf(mine) + 1)] ?? "15", theirs);
}
type Op = { type: string; side?: "a" | "b"; points?: string; sets?: [number, number][]; confirm_other?: boolean; tapped_at?: string };
type LastChange = { kind: string; by: string | null; device_id: string | null; at: string } | null;

const KIND_LABEL: Record<string, string> = {
  game: "a game", points: "the points", serve: "the server", start: "the start", new_set: "a new set",
  finish: "finishing", reopen: "reopening", set_score: "a score correction",
  walkover: "the walkover", retired: "the retirement", cancelled: "the cancellation",
};
type Queued = { clientId: string; op: Op; baseVersion: number };

/** One id per phone/browser: lets the server tell "my own earlier taps" from
 *  "another scorer changed this" when replaying taps after a signal drop. */
function deviceId() {
  try {
    let d = localStorage.getItem("pulse.device");
    if (!d) { d = crypto.randomUUID(); localStorage.setItem("pulse.device", d); }
    return d;
  } catch { return crypto.randomUUID(); }
}

export function ScoringConsole({ initial, locked, canResult, players, sides, courts = [] }: {
  initial: MatchRow;
  courts?: string[];                     // the event's courts, for "which court is this on?"
  locked: boolean;
  canResult: boolean;                    // host/admin may record walkovers
  players: { id: string; name: string }[];
  sides: Record<string, string | null>;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { rows } = useLiveMatches([initial], { kind: "match", id: initial.id });
  // The database answers every tap with the match's new state. Use that answer
  // straight away, so the screen never falls back to an older score while the
  // live push is on its way (or if it never arrives).
  type Confirmed = Pick<MatchRow, "status" | "sets" | "live_state" | "version" | "result" | "winner">;
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const pushed = rows[0] ?? initial;
  const server: MatchRow = confirmed && confirmed.version > pushed.version ? { ...pushed, ...confirmed } : pushed;
  const keep = (data: unknown) => {
    const d = data as Confirmed | null;
    if (d && typeof d.version === "number") setConfirmed((c) => (!c || d.version >= c.version ? d : c));
  };
  // knockout rounds / the final can have their own rules (e.g. set to 7, final to 8)
  const scoring = (server.scoring ?? server.tournament_categories?.scoring ?? "bo3") as Scoring;
  const qKey = `pulse.queue.${initial.id}`;

  // ── one court, one live match ──────────────────────────────────────────
  // Pairs don't always go to the court on the schedule. If another match is
  // already live on this match's court, ask which court it's really on.
  const [otherLive, setOtherLive] = useState<{ id: string; court: string; who: string }[]>([]);
  const [picking, setPicking] = useState(false);
  const [moving, setMoving] = useState(false);
  const loadOtherLive = useCallback(async () => {
    const { data } = await supabase.from("matches")
      .select("id, court, a1p:players!matches_a1_fkey(full_name), a2p:players!matches_a2_fkey(full_name), b1p:players!matches_b1_fkey(full_name), b2p:players!matches_b2_fkey(full_name)")
      .eq("tournament_id", initial.tournament_id).eq("status", "live").neq("id", initial.id);
    type R = { id: string; court: string; a1p: { full_name: string }; a2p: { full_name: string } | null; b1p: { full_name: string }; b2p: { full_name: string } | null };
    const first = (n: string) => n.split(" ")[0];
    setOtherLive(((data ?? []) as unknown as R[]).map((r) => ({
      id: r.id, court: r.court,
      who: `${first(r.a1p.full_name)}${r.a2p ? ` & ${first(r.a2p.full_name)}` : ""} v ${first(r.b1p.full_name)}${r.b2p ? ` & ${first(r.b2p.full_name)}` : ""}`,
    })));
  }, [supabase, initial.tournament_id, initial.id]);
  useEffect(() => {
    void loadOtherLive();
    const iv = setInterval(() => void loadOtherLive(), 15000);
    return () => clearInterval(iv);
  }, [loadOtherLive]);

  const [queue, setQueue] = useState<Queued[]>(() => {
    try { return JSON.parse(localStorage.getItem(qKey) ?? "[]") as Queued[]; } catch { return []; }
  });
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [online, setOnline] = useState(true);
  const dev = useRef<string>("");
  useEffect(() => { dev.current = deviceId(); }, []);
  useEffect(() => { try { localStorage.setItem(qKey, JSON.stringify(queue)); } catch { /* private mode */ } }, [queue, qKey]);

  // Optimistic view: server state + taps not yet confirmed.
  const view = useMemo(() => {
    let sets = server.sets.map((s) => [...s] as [number, number]);
    let pts = server.live_state?.points ?? "0-0";
    let serving = server.live_state?.serving ?? null;
    let status = server.status;
    for (const { op } of queue) {
      if (op.type === "game" && op.side) {
        if (!sets.length) sets = [[0, 0]];
        let last = sets.length - 1;
        if (setComplete(scoring, last, sets[last]![0], sets[last]![1])) { sets.push([0, 0]); last++; }
        sets[last]![op.side === "a" ? 0 : 1]++;
        pts = "0-0"; if (serving) serving = serving === "a" ? "b" : "a"; status = "live";
      } else if (op.type === "points" && op.points) pts = op.points;
      else if (op.type === "serve" && op.side) serving = op.side;
      else if (op.type === "new_set") sets.push([0, 0]);
      else if (op.type === "start") { status = "live"; if (!sets.length) sets = [[0, 0]]; }
    }
    return { sets, pts, serving, status };
  }, [server, queue, scoring]);

  // Send queued taps in order; stop at the first failure.
  const flush = useCallback(async () => {
    if (sending) return;
    setSending(true);
    try {
      // Taps made while this loop is sending are appended to the queue state;
      // only ever remove the taps that were sent, never overwrite the queue.
      const q = [...queue];
      for (const item of q) {
        const { data, error } = await supabase.rpc("apply_score", {
          p_match: initial.id, p_client_id: item.clientId,
          p_op: { ...item.op, device_id: dev.current, expected_version: item.baseVersion },
        });
        if (!error) keep(data);
        if (error) {
          if (/fetch|network|Failed/i.test(error.message)) { setOnline(false); break; }   // offline: keep queue
          // conflict or rule: drop everything queued (it was based on a stale score), show the latest
          if (error.code === "PC409") { void loadOtherLive(); setPicking(true); }
          setErr(error.code === "PT409" ? "Another device updated this score. Showing the latest score; check it and tap again." : error.message);
          setQueue([]);
          break;
        }
        setOnline(true);
        setQueue((cur) => cur.filter((x) => x.clientId !== item.clientId));
      }
    } finally { setSending(false); }
  }, [queue, sending, supabase, initial.id, loadOtherLive]);

  useEffect(() => {
    if (!queue.length || sending) return;
    const h = setTimeout(() => void flush(), 0);      // send outside the render pass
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
    // base version = what this device last saw from the server (+ its own queued taps)
    // tapped_at = when the scorer touched the screen. A tap queued without signal reaches the server
    // later, and the video clips are cut from this time (vision/pulse_vision/sync.py).
    const timed: Op = { ...op, tapped_at: new Date().toISOString() };
    setQueue((q) => [...q, { clientId: crypto.randomUUID(), op: timed, baseVersion: q.length ? q[0]!.baseVersion : server.version }]);
  }

  // What Undo would take back, so the scorer never undoes someone else's tap blind.
  const [last, setLast] = useState<LastChange>(null);
  useEffect(() => {
    let alive = true;
    void supabase.rpc("last_score_change", { p_match: initial.id }).then(({ data }) => {
      if (alive) setLast((data as LastChange) ?? null);
    });
    return () => { alive = false; };
  }, [supabase, initial.id, server.version]);
  const lastIsMine = !last || last.device_id === dev.current;
  const undoLabel = !last ? "Undo"
    : `Undo ${KIND_LABEL[last.kind] ?? last.kind}${lastIsMine ? "" : ` (${last.by ?? "other device"})`}`;

  // undo/finish/reopen/corrections go straight to the server (need the real state)
  async function direct(op: Op, confirm?: string) {
    if (confirm && !window.confirm(confirm)) return;
    if (queue.length) { setErr("Wait until all taps are sent."); return; }
    setErr(null);
    const { data, error } = await supabase.rpc("apply_score", {
      p_match: initial.id, p_client_id: crypto.randomUUID(),
      p_op: { ...op, tapped_at: new Date().toISOString(), device_id: dev.current, expected_version: server.version },
    });
    if (!error) keep(data);
    if (error?.code === "PT412" && op.type === "undo" && !op.confirm_other) {
      // the last change came from another phone: say whose, and only undo it if confirmed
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
    const reason = window.prompt("Reason (kept in the log):");
    if (!reason || reason.trim().length < 3) return;
    const { error } = await supabase.rpc("set_match_result", { p_match: initial.id, p_result: kind, p_winner: w as "a", p_reason: reason.trim() });
    if (error) setErr(error.message); else router.refresh();
  }

  const teams: [string, string] = [sideName(server, "a"), sideName(server, "b")];
  const short = (t: string) => t.split(" & ").map((n) => n.split(" ")[0]).join(" & ");
  const cur = view.sets.length ? view.sets[view.sets.length - 1]! : [0, 0];
  const [pa, pb] = view.pts.split("-");
  const done = view.status === "final";
  const disabled = locked || server.status === "voided";
  const live = view.status === "live";
  const [wa, wb] = setsWon({ sets: view.sets }, scoring);
  const decided = Math.max(wa, wb) >= setsToWin(scoring);
  const [more, setMore] = useState(false);
  const clash = !done && server.status !== "voided" ? otherLive.find((x) => x.court && x.court === server.court) : undefined;
  const courtList = [...new Set([...courts, ...(server.court ? [server.court] : []), ...otherLive.map((x) => x.court).filter(Boolean)])];

  async function moveTo(c: string, thenStart: boolean) {
    setErr(null); setMoving(true);
    const { error } = await supabase.rpc("move_match_court", { p_match: initial.id, p_court: c });
    setMoving(false);
    if (error) { setErr(error.message); void loadOtherLive(); return; }
    setPicking(false);
    await loadOtherLive();
    if (thenStart) tap({ type: "start" });
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {err && <Notice tone="danger">{err}</Notice>}
      {locked && <Notice tone="warn">{canResult ? "Results are locked. You can still add a video link below." : "Scoring isn't open for this match."}</Notice>}
      {queue.length > 0 && !online && (
        <Notice tone="warn">No signal: {queue.length} tap(s) saved on this phone. They&apos;ll be sent automatically.</Notice>
      )}

      {!disabled && (clash || picking) && (
        <CourtPicker
          current={server.court} courts={courtList} otherLive={otherLive} clash={clash} live={live} moving={moving}
          onPick={(c) => void moveTo(c, !live)} onCancel={clash ? undefined : () => setPicking(false)} />
      )}

      {/* scoreboard */}
      <Card className="p-4 text-center">
        <div className="mb-2 flex items-center justify-between text-xs text-ink-3">
          <span>Set {Math.max(1, view.sets.length)}{view.sets.length > 1 && ` · ${view.sets.slice(0, -1).map((x) => x.join("-")).join(", ")}`}</span>
          {live ? <LiveBadge /> : <Pill tone={done ? "brand" : "neutral"}>{done ? (RESULT_LABEL[server.result] ?? "Final") : server.status === "voided" ? "Voided" : "Not started"}</Pill>}
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          {([0, 1] as const).map((side) => (
            <div key={side} className={cx(side ? "order-3" : "order-1")}>
              <p className="truncate text-xs font-semibold text-ink-2">{short(teams[side])}</p>
              <p className="text-4xl score font-bold">{cur[side]}</p>
            </div>
          ))}
          <p className="order-2 pb-2 text-xs uppercase tracking-wide text-ink-3">Games</p>
        </div>
        {live && !decided && (
          <div className="mt-3 rounded-xl bg-surface-2 py-3">
            <p className="text-xs uppercase tracking-wide text-ink-3">Current game</p>
            <p className="score text-6xl font-bold">{pa} <span className="text-ink-3">–</span> {pb}</p>
          </div>
        )}
        <p className="mt-2 text-xs text-ink-3">{scoringLabel(scoring)}</p>
      </Card>

      {!done && !disabled && (
        <>
          {!live ? (
            clash ? null : <Button className="min-h-16 w-full text-lg" onClick={() => tap({ type: "start" })}>Start match{server.court ? ` on ${server.court}` : ""}</Button>
          ) : decided ? (
            <Button className="min-h-16 w-full text-lg"
              onClick={() => void direct({ type: "finish" }, "Finish this match with the current score?")}>Match over · Finish</Button>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {([0, 1] as const).map((side) => {
                const sd = side ? "b" : "a";
                return (
                  <button key={side} type="button" onClick={() => tap(pointOp(scoring, view.sets, view.pts, sd))}
                    aria-label={`Point to ${teams[side]}`}
                    className={cx("relative min-h-48 rounded-3xl border-2 px-3 text-ink transition active:scale-[0.97] active:border-brand",
                      view.serving === sd ? "border-brand/70 bg-brand-soft" : "border-line bg-surface-2")}>
                    <span className="block text-[11px] font-bold uppercase tracking-[0.08em] text-ink-3">Point</span>
                    <span className="score mt-1 block text-7xl font-bold leading-none text-brand">{side ? pb : pa}</span>
                    <span className="mt-3 block truncate text-[15px] font-semibold">{short(teams[side])}</span>
                    <span className={cx("mt-1 block text-[11px] font-bold uppercase tracking-[0.06em]", view.serving === sd ? "text-brand" : "text-ink-3")}>
                      {view.serving === sd ? "Serving" : view.serving ? "Receiving" : "Tap if they won the point"}
                    </span>
                    {view.serving === sd && <span aria-label="serving" className="absolute right-3 top-3 h-4 w-4 rounded-full bg-ball" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex justify-center">
            <button type="button" disabled={!last} onClick={() => void direct({ type: "undo" })}
              className="rounded-full border border-line bg-surface px-5 py-2.5 text-sm font-semibold disabled:opacity-40">
              ↶ {lastIsMine ? "Undo last point" : undoLabel}
            </button>
          </div>

          <div className="text-center">
            <button type="button" className="text-xs font-semibold text-ink-3" onClick={() => setMore(!more)}>{more ? "Hide options" : "More options"}</button>
          </div>
          {more && (
            <Card className="space-y-3 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-ink-3">Serving:</span>
                {(["a", "b"] as const).map((sd, i) => (
                  <button key={sd} type="button" onClick={() => tap({ type: "serve", side: sd })}
                    className={cx("rounded-lg px-2.5 py-1.5 text-xs font-semibold", view.serving === sd ? "bg-brand text-brand-ink" : "bg-surface-2")}>{short(teams[i]!)}</button>
                ))}
              </div>
              <Button variant="secondary" className="w-full" onClick={() => { setMore(false); void loadOtherLive(); setPicking(true); }}>
                Change court{server.court ? ` (now ${server.court})` : ""}
              </Button>
              <Button variant="danger" className="w-full"
                onClick={() => void direct({ type: "finish" }, "Finish this match with the current score? Ratings use it once the event is recognised.")}>Finish match now</Button>
              {canResult && (
                <div className="flex flex-wrap justify-center gap-3 text-xs">
                  <button type="button" className="font-semibold text-ink-2" onClick={() => void result("retired")}>Record retirement</button>
                  <button type="button" className="font-semibold text-ink-2" onClick={() => void result("walkover")}>Record walkover</button>
                  <button type="button" className="font-semibold text-ink-2" onClick={() => void result("cancelled")}>Not played</button>
                </div>
              )}
              <p className="text-center text-xs text-ink-3">No-show after the 10-minute grace period: record a walkover, not 6-0 6-0.</p>
            </Card>
          )}
        </>
      )}

      {done && !disabled && (
        <Button variant="secondary" className="w-full" onClick={() => void direct({ type: "reopen" }, "Reopen to correct the score?")}>
          Reopen to correct the score
        </Button>
      )}

      {canResult && (done || more) && <Extras matchId={initial.id} initialVideo={initial.video_url ?? ""} players={players} sides={sides} />}
    </div>
  );
}

/** "Which court is this match on?" Courts with another live match can't be picked.
 *  Shared with the pickleball/badminton scorer (pb-console.tsx). */
export function CourtPicker({ current, courts, otherLive, clash, live, moving, onPick, onCancel }: {
  current: string; courts: string[]; otherLive: { id: string; court: string; who: string }[];
  clash?: { court: string; who: string }; live: boolean; moving: boolean;
  onPick: (court: string) => void; onCancel?: () => void;
}) {
  return (
    <Card className="space-y-3 border-live/60 p-4">
      {clash ? (
        <div className="space-y-1">
          <p className="font-semibold text-live">{clash.court} already has a live match</p>
          <p className="text-sm text-ink-2">{clash.who} is being scored on {clash.court}. {live ? "If this match is on another court, move it so the live scores show correctly." : "Which court is this match really being played on?"}</p>
        </div>
      ) : (
        <p className="font-semibold">Which court is this match on?</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {courts.map((c) => {
          const busy = otherLive.find((x) => x.court === c);
          const here = c === current;
          return (
            <button key={c} type="button" disabled={moving || !!busy || here}
              onClick={() => onPick(c)}
              className={cx("rounded-xl border px-3 py-3 text-left text-sm font-semibold disabled:cursor-not-allowed",
                busy || here ? "border-line bg-surface-2 text-ink-3" : "border-brand bg-surface text-ink hover:bg-surface-2")}>
              {c}
              <span className="block text-xs font-normal">
                {busy ? `Live: ${busy.who}` : here ? "Current court" : live ? "Move here" : "Free · start here"}
              </span>
            </button>
          );
        })}
      </div>
      {clash && <p className="text-xs text-ink-3">If the match on {clash.court} has actually finished, its scorer needs to tap Finish first. Then you can start here.</p>}
      {onCancel && <button type="button" className="text-xs font-semibold text-ink-3" onClick={onCancel}>Cancel</button>}
    </Card>
  );
}

function Extras({ matchId, initialVideo, players, sides }: {
  matchId: string; initialVideo: string; players: { id: string; name: string }[]; sides: Record<string, string | null>;
}) {
  const [video, setVideo] = useState(initialVideo);
  const [s, setS] = useState(sides);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const keys = ["a1", "a2", "b1", "b2"];

  async function saveExtras() {
    setErr(null); setMsg(null);
    const { error } = await createClient().rpc("set_match_details", {
      p_match: matchId, p_video_url: video, p_sides: Object.fromEntries(Object.entries(s).filter(([, v]) => v)),
    });
    if (error) setErr(error.message); else setMsg("Saved");
  }

  return (
    <Card className="space-y-3 p-4">
      <p className="font-semibold">Video & court sides</p>
      <input className={inputCls} placeholder="YouTube live or recording link" value={video} onChange={(e) => setVideo(e.target.value)} inputMode="url" />
      <div className="space-y-1.5">
        <p className="text-xs text-ink-3">Which side did each player play? (Optional, for future side-specific ratings.)</p>
        {players.map((p, i) => (
          <div key={p.id} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {([["D", "Right (drive)"], ["R", "Left (revés)"]] as const).map(([v, label]) => (
              <button key={v} type="button" onClick={() => setS({ ...s, [keys[i]!]: v })}
                className={cx("rounded-lg px-2.5 py-1.5 text-xs font-semibold", s[keys[i]!] === v ? "bg-brand text-brand-ink" : "bg-surface-2")}>{label}</button>
            ))}
          </div>
        ))}
      </div>
      {err && <p className="text-sm text-danger">{err}</p>}
      <div className="flex items-center gap-3">
        <Button variant="secondary" onClick={saveExtras}>Save</Button>
        {msg && <span className="text-sm text-brand">{msg}</span>}
      </div>
    </Card>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, cx, inputCls, LiveBadge, Notice, Pill } from "@/components/ui";
import { type MatchRow, RESULT_LABEL, type Scoring } from "@/lib/queries";
import { setComplete, scoringLabel } from "@/lib/scoring";
import { createClient } from "@/lib/supabase/client";
import { useLiveMatches } from "@/lib/use-live-matches";

const POINTS = ["0", "15", "30", "40", "AD"];
type Op = { type: string; side?: "a" | "b"; points?: string; sets?: [number, number][]; confirm_other?: boolean };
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

export function ScoringConsole({ initial, locked, canResult, players, sides }: {
  initial: MatchRow;
  locked: boolean;
  canResult: boolean;                    // host/admin may record walkovers
  players: { id: string; name: string }[];
  sides: Record<string, string | null>;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const { rows } = useLiveMatches([initial], { kind: "match", id: initial.id });
  const server = rows[0] ?? initial;
  // knockout rounds / the final can have their own rules (e.g. set to 7, final to 8)
  const scoring = (server.scoring ?? server.tournament_categories?.scoring ?? "bo3") as Scoring;
  const qKey = `pulse.queue.${initial.id}`;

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
        const { error } = await supabase.rpc("apply_score", {
          p_match: initial.id, p_client_id: item.clientId,
          p_op: { ...item.op, device_id: dev.current, expected_version: item.baseVersion },
        });
        if (error) {
          if (/fetch|network|Failed/i.test(error.message)) { setOnline(false); break; }   // offline: keep queue
          // conflict or rule: drop everything queued (it was based on a stale score), show the latest
          setErr(error.code === "PT409" ? "Another device updated this score. Showing the latest score; check it and tap again." : error.message);
          setQueue([]);
          break;
        }
        setOnline(true);
        setQueue((cur) => cur.filter((x) => x.clientId !== item.clientId));
      }
    } finally { setSending(false); }
  }, [queue, sending, supabase, initial.id]);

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
    setQueue((q) => [...q, { clientId: crypto.randomUUID(), op, baseVersion: q.length ? q[0]!.baseVersion : server.version }]);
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
    const { error } = await supabase.rpc("apply_score", {
      p_match: initial.id, p_client_id: crypto.randomUUID(),
      p_op: { ...op, device_id: dev.current, expected_version: server.version },
    });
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

  const teams: [string, string] = [`${server.a1p.full_name} & ${server.a2p.full_name}`, `${server.b1p.full_name} & ${server.b2p.full_name}`];
  const cur = view.sets.length ? view.sets[view.sets.length - 1]! : [0, 0];
  const [pa, pb] = view.pts.split("-");
  const done = view.status === "final";
  const disabled = locked || server.status === "voided";
  const curDone = setComplete(scoring, view.sets.length - 1, cur[0]!, cur[1]!);

  return (
    <div className="space-y-4">
      {err && <Notice tone="danger">{err}</Notice>}
      {locked && <Notice tone="warn">{canResult ? "Results are locked. You can still add a video link below." : "Scoring isn't open for this match."}</Notice>}
      {queue.length > 0 && (
        <Notice tone="warn">{online ? `Sending ${queue.length} tap(s)…` : `No signal: ${queue.length} tap(s) saved on this phone. They'll be sent automatically.`}</Notice>
      )}

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between text-xs text-ink-3">
          <span>Set {Math.max(1, view.sets.length)}{view.sets.length > 1 && ` · earlier: ${view.sets.slice(0, -1).map((s) => s.join("-")).join(", ")}`} · {scoringLabel(scoring)}</span>
          {view.status === "live" ? <LiveBadge /> : <Pill tone={done ? "brand" : "neutral"}>{done ? (RESULT_LABEL[server.result] ?? "Final") : server.status === "voided" ? "Voided" : "Not started"}</Pill>}
        </div>
        {([0, 1] as const).map((side) => (
          <div key={side} className="flex items-center gap-3 py-2">
            <button type="button" disabled={disabled || done} onClick={() => tap({ type: "serve", side: side ? "b" : "a" })}
              aria-label={`${teams[side]} serving`} title="Tap to set server"
              className={cx("h-4 w-4 shrink-0 rounded-full border-2", view.serving === (side ? "b" : "a") ? "border-brand bg-ball" : "border-line")} />
            <span className="min-w-0 flex-1 truncate font-semibold">{teams[side]}</span>
            <span className="w-10 text-right text-4xl font-black tabular">{cur[side]}</span>
          </div>
        ))}
        {view.status === "live" && <p className="mt-1 text-center text-sm text-ink-2 tabular">Current game {pa}–{pb}</p>}
      </Card>

      {!done && !disabled && (
        <>
          {server.status === "scheduled" && view.status !== "live" && (
            <Button className="w-full" onClick={() => tap({ type: "start" })}>Start match</Button>
          )}
          <div className="grid grid-cols-2 gap-3">
            {([0, 1] as const).map((side) => (
              <button key={side} type="button" onClick={() => tap({ type: "game", side: side ? "b" : "a" })}
                className="min-h-28 rounded-2xl bg-brand px-3 text-brand-ink shadow-sm active:scale-[0.98]">
                <span className="block text-3xl font-black">+1 game</span>
                <span className="mt-1 block truncate text-xs font-semibold opacity-90">{teams[side].split(" & ").map((n) => n.split(" ")[0]).join(" & ")}</span>
              </button>
            ))}
          </div>
          <Card className="space-y-2 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">Points in this game (optional)</p>
            {([0, 1] as const).map((side) => (
              <div key={side} className="flex items-center gap-1.5">
                <span className="w-16 truncate text-xs text-ink-2">{teams[side].split(" ")[0]}</span>
                {POINTS.map((v) => (
                  <button key={v} type="button"
                    onClick={() => tap({ type: "points", points: side ? `${pa}-${v}` : `${v}-${pb}` })}
                    className={cx("min-h-10 flex-1 rounded-lg text-sm font-bold", (side ? pb : pa) === v ? "bg-brand text-brand-ink" : "bg-surface-2")}>
                    {v}
                  </button>
                ))}
              </div>
            ))}
          </Card>
          <div className="grid grid-cols-3 gap-2">
            <Button variant="secondary" disabled={!last} title={last ? `Last change ${new Date(last.at).toLocaleTimeString()}` : "Nothing to undo"}
              onClick={() => void direct({ type: "undo" })}>{undoLabel}</Button>
            <Button variant="secondary" disabled={!curDone} onClick={() => tap({ type: "new_set" })}>Next set</Button>
            <Button variant="danger" onClick={() => void direct({ type: "finish" }, "Finish this match with the current score? Ratings use it once the event is recognised.")}>Finish</Button>
          </div>
          <p className="text-center text-xs text-ink-3">Finished sets roll over automatically on the next game.</p>
          {canResult && (
            <div className="flex flex-wrap justify-center gap-3 text-xs">
              <button type="button" className="font-semibold text-ink-2" onClick={() => void result("retired")}>Record retirement</button>
              <button type="button" className="font-semibold text-ink-2" onClick={() => void result("walkover")}>Record walkover</button>
              <button type="button" className="font-semibold text-ink-2" onClick={() => void result("cancelled")}>Not played</button>
            </div>
          )}
        </>
      )}

      {done && !disabled && (
        <Button variant="secondary" className="w-full" onClick={() => void direct({ type: "reopen" }, "Reopen to correct the score?")}>
          Reopen to correct the score
        </Button>
      )}

      {canResult && <Extras matchId={initial.id} initialVideo={initial.video_url ?? ""} players={players} sides={sides} />}
    </div>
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

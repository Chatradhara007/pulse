"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Card, cx, Notice, Pill } from "@/components/ui";
import { type MatchRow, sideName } from "@/lib/queries";
import { useRpc } from "@/lib/use-rpc";
import { rubberName, RUBBER_SHORT } from "@/lib/league";

type Player = { id: string; name: string; gender: "M" | "F" };
type Side = { id: string; name: string; captain: string | null; players: Player[] };
type Rubber = { no: number; kind: string; home_players: string[] | null; away_players: string[] | null; match: MatchRow | null; conceded: "h" | "a" | null };
export type BattleData = {
  id: string; round: number; court: string; when: string;
  tournament: { id: string; name: string; status: string };
  home: Side; away: Side; rubbers: Rubber[];
  summary: { rubbers_home: number; rubbers_away: number; open: number; decider_needed: boolean; winner: string | null };
  rules: { points: number; win_by: number };
  decider: { points: number; win_by: number; system: string; team: boolean };
  canRun: boolean;
};

const select = "min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-[15px]";
/** who may fill each slot of a match: MD → two men, XD → a man and a woman, … */
function slots(kind: string): ("M" | "F" | "any")[] {
  switch (kind) {
    case "MS": return ["M"];
    case "WS": return ["F"];
    case "MD": return ["M", "M"];
    case "WD": return ["F", "F"];
    case "XD": return ["M", "F"];
    default: return ["any", "any"];
  }
}
const score = (m: MatchRow | null) => (m?.sets.length ? m.sets.map((s) => s.join("–")).join(", ") : "");

function SidePicker({ side, kind, value, onChange, playedWith }: {
  side: Side; kind: string; value: string[]; onChange: (v: string[]) => void; playedWith: Record<string, number>;
}) {
  const need = slots(kind);
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold">{side.name}</p>
      {need.map((g, i) => (
        <select key={i} className={select} value={value[i] ?? ""} aria-label={`${side.name} player ${i + 1}`}
          onChange={(e) => { const v = [...value]; v[i] = e.target.value; onChange(v); }}>
          <option value="">{g === "M" ? "Pick a man…" : g === "F" ? "Pick a woman…" : "Pick a player…"}</option>
          {side.players.filter((p) => g === "any" || p.gender === g).map((p) => (
            <option key={p.id} value={p.id} disabled={value.includes(p.id) && value[i] !== p.id}>
              {p.name}{p.id === side.captain ? " (C)" : ""}{playedWith[p.id] ? ` · played ${playedWith[p.id]}` : ""}
            </option>
          ))}
        </select>
      ))}
    </div>
  );
}

export function Battle({ data }: { data: BattleData }) {
  const router = useRouter();
  const { run, busy, error, setError } = useRpc();
  const { home, away, summary: s } = data;
  const regular = data.rubbers.filter((r) => r.kind !== "DEC");
  const dec = data.rubbers.find((r) => r.kind === "DEC") ?? null;
  const done = (r: Rubber) => !!r.conceded || r.match?.status === "final";
  const next = regular.find((r) => !done(r)) ?? null;
  const [openNo, setOpenNo] = useState<number | null>(next && !next.match ? next.no : null);
  const [pick, setPick] = useState<{ home: string[]; away: string[] }>({ home: [], away: [] });

  // how many matches each player has already played in this battle (shown in the picker)
  const playedWith: Record<string, number> = {};
  for (const r of regular) for (const p of [...(r.home_players ?? []), ...(r.away_players ?? [])]) if (r.match) playedWith[p] = (playedWith[p] ?? 0) + 1;

  // keep the scoreline fresh while the volunteer is on this screen
  useEffect(() => {
    const h = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(h);
  }, [router]);

  async function start(r: Rubber) {
    setError(null);
    const res = await run("league_start_rubber", { p_tie: data.id, p_no: r.no, p_home: pick.home.filter(Boolean), p_away: pick.away.filter(Boolean) }, { refresh: false });
    if (res.ok && res.data) router.push(`/host/m/${res.data as string}`);
  }
  async function startDecider(withPlayers: boolean) {
    setError(null);
    const res = await run("league_add_decider", withPlayers
      ? { p_tie: data.id, p_home: pick.home.filter(Boolean), p_away: pick.away.filter(Boolean) }
      : { p_tie: data.id, p_home: null, p_away: null }, { refresh: false });
    if (res.ok && res.data) router.push(`/host/m/${res.data as string}`);
  }
  const openPicker = (r: Rubber) => {
    setPick({ home: r.home_players ?? [], away: r.away_players ?? [] });
    setOpenNo(r.no); setError(null);
  };
  const complete = (k: string, p: { home: string[]; away: string[] }) =>
    p.home.filter(Boolean).length === slots(k).length && p.away.filter(Boolean).length === slots(k).length;

  return (
    <div className="space-y-4">
      <Card className="flex items-center justify-between gap-3 p-5">
        <div className="min-w-0 flex-1 text-right"><p className="truncate text-lg font-bold">{home.name}</p></div>
        <p className="score text-5xl font-black tabular" aria-label={`${s.rubbers_home} matches to ${s.rubbers_away}`}>{s.rubbers_home}<span className="mx-2 text-ink-3">–</span>{s.rubbers_away}</p>
        <div className="min-w-0 flex-1"><p className="truncate text-lg font-bold">{away.name}</p></div>
      </Card>
      {s.winner && <Notice tone="brand" title={`${s.winner === "home" ? home.name : s.winner === "away" ? away.name : "Nobody"} ${s.winner === "draw" ? "" : "win the battle"}`}>The table has been updated.</Notice>}
      {!data.canRun && (
        <Notice>{data.tournament.status !== "live"
          ? "Scoring opens when the host starts the event. You can see the battle in the meantime."
          : `View only. To run this battle, the host adds you as a scorer for ${data.court || "this event"}.`}</Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}

      <ol className="space-y-2">
        {regular.map((r) => {
          const m = r.match;
          const isNext = next?.no === r.no;
          const started = m && (m.status === "live" || m.status === "final" || m.sets.length > 0);
          return (
            <li key={r.no}>
              <Card className={cx("space-y-3 p-4", isNext && !s.winner && "border-brand")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="score w-10 text-lg font-bold text-ink-3">{RUBBER_SHORT[r.kind]}{regular.filter((x) => x.kind === r.kind).length > 1 ? regular.filter((x) => x.kind === r.kind && x.no <= r.no).length : ""}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{rubberName(data.rubbers, r)}</span>
                    {m ? <span className="block text-sm text-ink-2">{sideName(m, "a")} <span className="text-ink-3">v</span> {sideName(m, "b")}</span>
                      : r.conceded ? <span className="block text-sm text-warn">{r.conceded === "h" ? home.name : away.name} couldn&apos;t field it</span>
                      : <span className="block text-sm text-ink-3">Players revealed at the court</span>}
                  </span>
                  {m?.status === "final" ? <span className="score text-xl font-bold">{score(m)}</span>
                    : m?.status === "live" ? <Pill tone="live">Live {score(m)}</Pill>
                    : isNext ? <Pill tone="brand">Next</Pill> : null}
                </div>
                {data.canRun && m && m.status !== "final" && (
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/host/m/${m.id}`} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-[10px] bg-brand px-4 font-semibold text-brand-ink">
                      {m.status === "live" ? "Continue scoring" : "Score this match"}
                    </Link>
                    {!started && openNo !== r.no && <Button variant="secondary" onClick={() => openPicker(r)}>Change players</Button>}
                  </div>
                )}
                {data.canRun && !s.winner && !r.conceded && !started && openNo !== r.no && !m && (
                  <Button variant={isNext ? "primary" : "secondary"} className="w-full" onClick={() => openPicker(r)}>Pick players</Button>
                )}
                {data.canRun && openNo === r.no && !started && (
                  <div className="space-y-3 border-t border-line pt-3">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <SidePicker side={home} kind={r.kind} value={pick.home} playedWith={playedWith} onChange={(v) => setPick({ ...pick, home: v })} />
                      <SidePicker side={away} kind={r.kind} value={pick.away} playedWith={playedWith} onChange={(v) => setPick({ ...pick, away: v })} />
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => setOpenNo(null)}>Cancel</Button>
                      <Button className="flex-1" disabled={!!busy || !complete(r.kind, pick)} onClick={() => void start(r)}>
                        {busy ? "Opening…" : "Reveal line-up & start scoring"}
                      </Button>
                    </div>
                    <p className="text-xs text-ink-3">One game to {data.rules.points}, win by {data.rules.win_by}. The line-up shows on the live page as soon as you start, and can be changed until the first point.</p>
                  </div>
                )}
              </Card>
            </li>
          );
        })}

        {(s.decider_needed || dec) && (
          <li>
            <Card className={cx("space-y-3 p-4", !dec?.match || dec.match.status !== "final" ? "border-warn" : "")}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="score w-10 text-lg font-bold text-warn">GB</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Game Breaker</span>
                  <span className="block text-sm text-ink-2">
                    {data.decider.team ? `${home.name} v ${away.name}, whole squads` : dec?.match ? `${sideName(dec.match, "a")} v ${sideName(dec.match, "b")}` : "Two players a side"}
                    {" · "}one game to {data.decider.points}, win by {data.decider.win_by}, {data.decider.system === "rally" ? "rally" : "side-out"} scoring
                  </span>
                </span>
                {dec?.match?.status === "final" && <span className="score text-xl font-bold">{score(dec.match)}</span>}
                {dec?.match?.status === "live" && <Pill tone="live">Live {score(dec.match)}</Pill>}
              </div>
              {data.canRun && dec?.match && dec.match.status !== "final" && (
                <Link href={`/host/m/${dec.match.id}`} className="flex min-h-11 items-center justify-center rounded-[10px] bg-brand px-4 font-semibold text-brand-ink">
                  {dec.match.status === "live" ? "Continue scoring" : "Score the Game Breaker"}
                </Link>
              )}
              {data.canRun && !dec && (data.decider.team ? (
                <>
                  <Button className="w-full" disabled={!!busy} onClick={() => void startDecider(false)}>{busy ? "Opening…" : "Start the Game Breaker"}</Button>
                  <p className="text-xs text-ink-3">Scored as {home.name} v {away.name}; the captains&apos; names stand in on the scoresheet.</p>
                </>
              ) : openNo === 0 ? (
                <div className="space-y-3">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <SidePicker side={home} kind="DEC" value={pick.home} playedWith={playedWith} onChange={(v) => setPick({ ...pick, home: v })} />
                    <SidePicker side={away} kind="DEC" value={pick.away} playedWith={playedWith} onChange={(v) => setPick({ ...pick, away: v })} />
                  </div>
                  <Button className="w-full" disabled={!!busy || !complete("DEC", pick)} onClick={() => void startDecider(true)}>Reveal & start the Game Breaker</Button>
                </div>
              ) : (
                <Button className="w-full" onClick={() => { setPick({ home: [], away: [] }); setOpenNo(0); }}>Pick Game Breaker players</Button>
              ))}
            </Card>
          </li>
        )}
      </ol>
      {!data.rubbers.length && <p className="text-sm text-ink-3">This battle has no matches set up.</p>}
      <p className="text-center text-xs text-ink-3">
        <Link href={`/tournaments/${data.tournament.id}?tab=standings`} className="underline">Live table and all battles</Link>
        {" · "}This screen refreshes itself every 15 seconds.
      </p>
    </div>
  );
}

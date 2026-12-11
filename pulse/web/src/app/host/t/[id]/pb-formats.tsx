"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, cx, Field, inputCls, Notice, Pill } from "@/components/ui";
import { type MatchRow, sideName } from "@/lib/queries";
import { useRpc } from "@/lib/use-rpc";
import { RUBBER_LABEL, RUBBER_SHORT, rubberName, tieWhen } from "@/lib/league";
import { type Found, PlayerPicker } from "./tools";

const small = "rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm";

/** "11-7, 9-11, 11-5" → [[11,7],[9,11],[11,5]] (null if it doesn't read). */
export function parseGames(s: string): [number, number][] | null {
  const parts = s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const out: [number, number][] = [];
  for (const p of parts) {
    const m = p.match(/^(\d{1,2})[-–:](\d{1,2})$/);
    if (!m) return null;
    out.push([Number(m[1]), Number(m[2])]);
  }
  return out.length ? out : null;
}

// ── individual entries (singles, Americano / Mexicano, ladder) ─────────────
export function AddSingle({ tournamentId, categoryId, division }: { tournamentId: string; categoryId: string; division: "MD" | "WD" | "XD" | "OD" | "MS" | "WS" }) {
  const { run, busy, error, setError } = useRpc();
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<Found | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!open) return <button type="button" className="text-sm font-semibold text-brand" onClick={() => setOpen(true)}>+ Add a player</button>;
  return (
    <div className="space-y-3 rounded-xl bg-surface-2 p-3 text-sm">
      <p className="text-xs text-ink-3">Search every PULSE player first so returning players keep one profile. If the category is full they go on the waiting list.</p>
      <PlayerPicker key={done ?? "x"} tournamentId={tournamentId} division={division} placeholder="Player: name" onPick={setP} />
      {error && <p className="text-danger">{error}</p>}
      {done && <p className="text-brand">{done}</p>}
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => { setOpen(false); setError(null); }}>Close</Button>
        <Button disabled={!p || !!busy} onClick={async () => {
          const r = await run("host_add_single", { p_category: categoryId, p_player: p!.player_id, p_reason: "added by host" });
          if (r.ok) { setDone(`${p!.full_name} added.`); setP(null); }
        }}>Add player</Button>
      </div>
    </div>
  );
}

// ── Americano / Mexicano ───────────────────────────────────────────────────
export type SocialRow = { player_id: string; full_name: string; played: number; won: number; points_for: number; points_against: number; sat_out: number; rank: number };

export function SocialStandings({ rows }: { rows: SocialRow[] }) {
  if (!rows.length) return <p className="text-sm text-ink-3">No games played yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-sm tabular">
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-ink-3">
          <th className="px-2 py-1.5">#</th><th className="py-1.5">Player</th><th className="px-2 text-center" title="Games played">P</th>
          <th className="px-2 text-center" title="Won">W</th><th className="px-2 text-center" title="Sat out">Out</th>
          <th className="px-2 text-center" title="Points against">−</th><th className="px-2 text-center text-ink" title="Points scored by your side">Points</th>
        </tr></thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.player_id}>
              <td className="px-2 py-2 font-bold text-ink-3">{r.rank}</td>
              <td className="py-2 font-medium"><Link href={`/players/${r.player_id}`} className="hover:underline">{r.full_name}</Link></td>
              <td className="px-2 text-center">{r.played}</td><td className="px-2 text-center">{r.won}</td><td className="px-2 text-center">{r.sat_out}</td>
              <td className="px-2 text-center text-ink-3">{r.points_against}</td><td className="px-2 text-center text-base font-black">{r.points_for}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SocialAdmin({ categoryId, format, players, rows, matches, locked }: {
  categoryId: string; format: string; players: number; rows: SocialRow[]; matches: MatchRow[]; locked: boolean;
}) {
  const { run, busy, error } = useRpc();
  const rounds = [...new Set(matches.map((m) => m.draw_round ?? 0))].sort((a, b) => b - a);
  const current = rounds[0];
  const open = matches.some((m) => m.draw_round === current && m.status !== "final" && m.status !== "voided");
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        {format === "mexicano"
          ? "Mexicano: round 1 is random, then each court pairs the table (1st + 4th v 2nd + 3rd), so games stay close."
          : "Americano: partners change every round and opponents mix as evenly as possible."}{" "}
        Everyone plays one game per round; whoever has sat out the most plays next. {players} players.
      </p>
      {!locked && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={!!busy || open || players < 4} onClick={() => void run("pb_social_next_round", { p_category: categoryId })}>
            {busy === "pb_social_next_round" ? "Making the round…" : `Make round ${(current ?? 0) + 1}`}
          </Button>
          {current ? (
            <Button variant="secondary" disabled={!!busy} onClick={() => { if (window.confirm(`Take back round ${current}? Only possible before any game starts.`)) void run("pb_social_undo_round", { p_category: categoryId }); }}>
              Take back round {current}
            </Button>
          ) : null}
        </div>
      )}
      {open && <Notice>Round {current} is being played. The next round can be made once every game is finished.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Standings</p>
          <SocialStandings rows={rows} />
        </div>
        <div className="space-y-3">
          {rounds.map((r) => (
            <div key={r} className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Round {r}</p>
              {matches.filter((m) => m.draw_round === r).map((m) => (
                <Link key={m.id} href={`/host/m/${m.id}`} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:border-brand">
                  <span className="w-16 shrink-0 text-xs text-ink-3">{m.court}</span>
                  <span className="min-w-0 flex-1 truncate">{sideName(m, "a")} <span className="text-ink-3">v</span> {sideName(m, "b")}</span>
                  <span className="score text-base font-bold">{m.sets.length ? m.sets.map((s) => s.join("-")).join(" ") : m.status === "live" ? "Live" : "–"}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── ladder ────────────────────────────────────────────────────────────────
export type LadderPos = { entry_id: string; position: number; name: string };
export type LadderChallenge = { id: string; challenger: string; challenged: string; status: string; created_at: string; respond_by: string; match_id: string | null };

export function LadderAdmin({ categoryId, positions, challenges, range, days, locked }: {
  categoryId: string; positions: LadderPos[]; challenges: LadderChallenge[]; range: number; days: number; locked: boolean;
}) {
  const { run, busy, error } = useRpc();
  const [order, setOrder] = useState<string[] | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [score, setScore] = useState<Record<string, string>>({});
  const name = (e: string) => positions.find((p) => p.entry_id === e)?.name ?? "Withdrawn";
  const list = order ?? [...positions].sort((a, b) => a.position - b.position).map((p) => p.entry_id);
  const move = (i: number, d: number) => {
    const n = [...list]; const j = i + d;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j]!, n[i]!]; setOrder(n);
  };
  const openCh = challenges.filter((c) => c.status === "pending" || c.status === "accepted");
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">Players challenge up to {range} places above; the challenged player has {days} days to reply. Win as the challenger and you take the place; decline or don&apos;t reply and you drop one.</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-3">The ladder</p>
          <ol className="divide-y divide-line rounded-xl border border-line">
            {list.map((e, i) => (
              <li key={e} className="flex items-center gap-2 px-3 py-2 text-sm">
                <span className="score w-6 text-lg font-bold text-ink-3">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{name(e)}</span>
                {!locked && <>
                  <button type="button" className="px-1.5 text-ink-3 hover:text-ink" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="px-1.5 text-ink-3 hover:text-ink" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>
                </>}
              </li>
            ))}
            {!list.length && <li className="px-3 py-3 text-sm text-ink-3">Players join at the bottom when they register.</li>}
          </ol>
          {order && (
            <div className="flex gap-2">
              <Button disabled={!!busy} onClick={async () => { const r = await run("ladder_set_order", { p_category: categoryId, p_entries: order }); if (r.ok) setOrder(null); }}>Save order</Button>
              <Button variant="secondary" onClick={() => setOrder(null)}>Cancel</Button>
            </div>
          )}
        </div>
        <div className="space-y-3">
          {!locked && (
            <div className="space-y-2 rounded-xl bg-surface-2 p-3 text-sm">
              <p className="font-semibold">Record a challenge for players</p>
              <div className="flex flex-wrap gap-2">
                <select className={small} value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Challenger…</option>{list.map((e, i) => <option key={e} value={e}>{i + 1}. {name(e)}</option>)}</select>
                <select className={small} value={to} onChange={(e) => setTo(e.target.value)}><option value="">challenges…</option>{list.map((e, i) => <option key={e} value={e}>{i + 1}. {name(e)}</option>)}</select>
                <Button variant="secondary" disabled={!from || !to || !!busy} onClick={() => void run("ladder_challenge", { p_category: categoryId, p_target: to, p_challenger: from })}>Create</Button>
              </div>
            </div>
          )}
          <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Open challenges</p>
          {openCh.map((c) => (
            <div key={c.id} className="space-y-2 rounded-xl border border-line p-3 text-sm">
              <p><b>{name(c.challenger)}</b> challenged <b>{name(c.challenged)}</b> <Pill tone={c.status === "pending" ? "warn" : "brand"} className="ml-1">{c.status === "pending" ? "Waiting for reply" : "Accepted: play it"}</Pill></p>
              {c.status === "pending" && <p className="text-xs text-ink-3">Reply by {new Date(c.respond_by).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</p>}
              {!locked && c.status === "pending" && (
                <div className="flex gap-2">
                  <Button variant="secondary" disabled={!!busy} onClick={() => void run("ladder_respond", { p_challenge: c.id, p_accept: true })}>Accept for them</Button>
                  <Button variant="ghost" disabled={!!busy} onClick={() => void run("ladder_respond", { p_challenge: c.id, p_accept: false })}>Decline (drops one)</Button>
                </div>
              )}
              {!locked && c.status === "accepted" && (
                <div className="flex flex-wrap items-center gap-2">
                  <input className={cx(small, "w-40")} placeholder="Score, e.g. 11-7" value={score[c.id] ?? ""} onChange={(e) => setScore({ ...score, [c.id]: e.target.value })} />
                  <Button variant="secondary" disabled={!!busy || !parseGames(score[c.id] ?? "")}
                    onClick={() => void run("ladder_report", { p_challenge: c.id, p_sets: parseGames(score[c.id] ?? "") })}>Record result</Button>
                  {c.match_id && <Link className="text-xs font-semibold text-brand" href={`/host/m/${c.match_id}`}>or score it live</Link>}
                </div>
              )}
              {c.status === "accepted" && <p className="text-xs text-ink-3">Score order: {name(c.challenger)} first.</p>}
            </div>
          ))}
          {!openCh.length && <p className="text-sm text-ink-3">No open challenges.</p>}
          {challenges.some((c) => !openCh.includes(c)) && (
            <details className="text-sm">
              <summary className="cursor-pointer text-ink-2">History</summary>
              <ul className="mt-2 space-y-1">
                {challenges.filter((c) => !openCh.includes(c)).slice(0, 30).map((c) => (
                  <li key={c.id} className="text-ink-2">{name(c.challenger)} → {name(c.challenged)}: {c.status}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

// ── league ────────────────────────────────────────────────────────────────
export type Squad = { id: string; name: string; captain?: string | null; players: { id: string; name: string; gender: "M" | "F" }[] };
export type Rubber = { no: number; kind: string; home_players: string[] | null; away_players: string[] | null; match: MatchRow | null; conceded: "h" | "a" | null };
export type Tie = { id: string; round: number; home: string; away: string; scheduled_on: string | null; starts_at?: string | null; court?: string; rubbers: Rubber[];
  summary: { rubbers_home: number; rubbers_away: number; open: number; decider_needed: boolean; winner: string | null } };
export type TableRow = { squad_id: string; name: string; played: number; won: number; drawn: number; lost: number; points: number;
  rubbers_for: number; rubbers_against: number; games_for: number; games_against: number; points_for: number; points_against: number; rank: number };

export { RUBBER_LABEL, RUBBER_SHORT, rubberName, tieWhen };

export function LeagueTable({ rows }: { rows: TableRow[] }) {
  if (!rows.length) return <p className="text-sm text-ink-3">No squads yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm tabular">
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-ink-3">
          <th className="px-2 py-1.5">#</th><th>Squad</th><th className="px-1.5 text-center">P</th><th className="px-1.5 text-center">W</th>
          <th className="px-1.5 text-center">D</th><th className="px-1.5 text-center">L</th><th className="px-2 text-center" title="Rubbers won-lost">Rubbers</th>
          <th className="px-2 text-center" title="Game difference">Games ±</th><th className="px-2 text-center" title="Point difference">Pts ±</th><th className="px-2 text-center text-ink">Pts</th>
        </tr></thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.squad_id}>
              <td className="px-2 py-2 font-bold text-ink-3">{r.rank}</td><td className="py-2 font-semibold">{r.name}</td>
              <td className="px-1.5 text-center">{r.played}</td><td className="px-1.5 text-center">{r.won}</td><td className="px-1.5 text-center">{r.drawn}</td><td className="px-1.5 text-center">{r.lost}</td>
              <td className="px-2 text-center">{r.rubbers_for}-{r.rubbers_against}</td>
              <td className="px-2 text-center">{r.games_for - r.games_against > 0 ? "+" : ""}{r.games_for - r.games_against}</td>
              <td className="px-2 text-center">{r.points_for - r.points_against > 0 ? "+" : ""}{r.points_for - r.points_against}</td>
              <td className="px-2 text-center text-base font-black">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-ink-3">3 points for a tie won, 1 for a draw. Then rubbers won, game difference, point difference, head-to-head.</p>
    </div>
  );
}

function SquadEditor({ tournamentId, categoryId, squad, onDone }: { tournamentId: string; categoryId: string; squad?: Squad; onDone: () => void }) {
  const { run, busy, error } = useRpc();
  const [name, setName] = useState(squad?.name ?? "");
  const [players, setPlayers] = useState<{ id: string; name: string }[]>(squad?.players ?? []);
  const [k, setK] = useState(0);
  return (
    <div className="space-y-3 rounded-xl bg-surface-2 p-3 text-sm">
      <Field label="Squad name"><input className={inputCls} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jubilee Smashers" /></Field>
      <div className="flex flex-wrap gap-1.5">
        {players.map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold">
            {p.name}<button type="button" aria-label={`Remove ${p.name}`} className="text-ink-3 hover:text-danger" onClick={() => setPlayers(players.filter((x) => x.id !== p.id))}>×</button>
          </span>
        ))}
        {!players.length && <span className="text-xs text-ink-3">No players yet.</span>}
      </div>
      <PlayerPicker key={k} tournamentId={tournamentId} division="OD" placeholder="Add a player: name"
        onPick={(p) => { if (!players.some((x) => x.id === p.player_id)) setPlayers([...players, { id: p.player_id, name: p.full_name }]); setK(k + 1); }} />
      {error && <p className="text-danger">{error}</p>}
      <div className="flex gap-2">
        <Button disabled={!!busy || name.trim().length < 2} onClick={async () => {
          const r = await run("league_save_squad", { p_category: categoryId, p_squad: squad?.id ?? null, p_name: name, p_players: players.map((p) => p.id) });
          if (r.ok) onDone();
        }}>{busy ? "Saving…" : "Save squad"}</Button>
        <Button variant="secondary" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}

function TieWhenEditor({ tie }: { tie: Tie }) {
  const { run, busy, error } = useRpc();
  const local = (iso?: string | null) => {
    if (!iso) return "";
    const d = new Date(new Date(iso).getTime() + 330 * 60_000);            // India time for the input
    return d.toISOString().slice(0, 16);
  };
  const [when, setWhen] = useState(local(tie.starts_at));
  const [court, setCourt] = useState(tie.court ?? "");
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg bg-surface-2 p-2.5 text-xs">
      <Field label="Starts (India time)"><input type="datetime-local" className={small} value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
      <Field label="Court"><input className={cx(small, "w-36")} maxLength={30} value={court} placeholder="e.g. Center Court" onChange={(e) => setCourt(e.target.value)} /></Field>
      <Button variant="secondary" className="min-h-9" disabled={!!busy}
        onClick={() => void run("league_update_tie", { p_tie: tie.id, p_starts_at: when ? `${when}:00+05:30` : null, p_court: court })}>Save</Button>
      {error && <span className="text-danger">{error}</span>}
      <span className="basis-full text-ink-3">Volunteers scoring a court can run the battles on it.</span>
    </div>
  );
}

/** The decider's rules: one game to N, win by, scoring system, whole team or named players. */
export function DeciderSettings({ categoryId, rules, system, team, locked }: {
  categoryId: string; rules: { points: number; win_by: number }; system: string | null; team: boolean; locked: boolean;
}) {
  const { run, busy, error } = useRpc();
  const [f, setF] = useState({ points: rules.points, win_by: rules.win_by, system: system ?? "", team });
  const [saved, setSaved] = useState(false);
  return (
    <div className="space-y-2 rounded-xl bg-surface-2 p-3 text-sm">
      <p className="font-semibold">Game Breaker (played when a battle is level)</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="One game to"><input type="number" min={5} max={31} className={cx(small, "w-20")} value={f.points} disabled={locked}
          onChange={(e) => setF({ ...f, points: Number(e.target.value) || 11 })} /></Field>
        <Field label="Win by"><select className={small} value={f.win_by} disabled={locked} onChange={(e) => setF({ ...f, win_by: Number(e.target.value) })}>
          <option value={2}>2</option><option value={1}>1</option></select></Field>
        <Field label="Scoring"><select className={small} value={f.system} disabled={locked} onChange={(e) => setF({ ...f, system: e.target.value })}>
          <option value="">Same as the matches</option><option value="rally">Rally</option><option value="sideout">Side-out</option></select></Field>
        <label className="flex min-h-9 items-center gap-2"><input type="checkbox" checked={f.team} disabled={locked} onChange={(e) => setF({ ...f, team: e.target.checked })} /> Whole team plays (no line-up)</label>
        {!locked && <Button variant="secondary" className="min-h-9" disabled={!!busy} onClick={async () => {
          const r = await run("league_set_decider", { p_category: categoryId, p_points: f.points, p_win_by: f.win_by, p_system: f.system || null, p_team: f.team });
          setSaved(r.ok);
        }}>Save</Button>}
      </div>
      {saved && <p className="text-xs text-brand">Saved. Applies to Game Breakers created from now on.</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

function TieCard({ tie, squads, locked }: { tie: Tie; squads: Squad[]; locked: boolean }) {
  const { run, busy, error } = useRpc();
  const home = squads.find((s) => s.id === tie.home), away = squads.find((s) => s.id === tie.away);
  const [open, setOpen] = useState(false);
  const regular = tie.rubbers.filter((r) => r.kind !== "DEC");
  const init = (side: "home" | "away") => Object.fromEntries(regular.map((r) => [r.no, (side === "home" ? r.home_players : r.away_players) ?? []]));
  const [lineup, setLineup] = useState<Record<"home" | "away", Record<number, string[]>>>({ home: init("home"), away: init("away") });
  const [dec, setDec] = useState<{ home: string[]; away: string[] }>({ home: ["", ""], away: ["", ""] });
  const fits = (kind: string, g: "M" | "F") => (kind === "MS" || kind === "MD" ? g === "M" : kind === "WS" || kind === "WD" ? g === "F" : true);
  const nameOf = (id: string) => [...(home?.players ?? []), ...(away?.players ?? [])].find((p) => p.id === id)?.name ?? id;
  const s = tie.summary;
  return (
    <div className="space-y-2 rounded-xl border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-ink-3">R{tie.round}{tieWhen(tie) ? ` · ${tieWhen(tie)}` : ""}{tie.court ? ` · ${tie.court}` : ""}</span>
        <span className="min-w-0 flex-1 font-semibold">{home?.name} <span className="score mx-1 text-lg">{s.rubbers_home}–{s.rubbers_away}</span> {away?.name}</span>
        {s.winner ? <Pill tone="brand">{s.winner === "draw" ? "Drawn" : `${s.winner === "home" ? home?.name : away?.name} win`}</Pill>
          : s.decider_needed ? <Pill tone="warn">{tie.rubbers.some((r) => r.kind === "DEC") ? "Decider to play" : "Decider needed"}</Pill> : <Pill>{s.open} to play</Pill>}
        <Link href={`/score/tie/${tie.id}`} className="text-xs font-semibold text-brand">Battle console</Link>
        <button type="button" className="text-xs font-semibold text-brand" onClick={() => setOpen(!open)}>{open ? "Close" : "Lineups & results"}</button>
      </div>
      {open && (
        <div className="space-y-3">
          {error && <Notice tone="danger">{error}</Notice>}
          {!locked && <TieWhenEditor tie={tie} />}
          <div className="divide-y divide-line rounded-lg border border-line">
            {tie.rubbers.map((r) => (
              <div key={r.no} className="flex flex-wrap items-center gap-2 px-2.5 py-2">
                <span className="w-32 shrink-0 text-xs font-semibold">{r.no}. {rubberName(tie.rubbers, r)}</span>
                {(["home", "away"] as const).map((side) => {
                  const sq = side === "home" ? home : away;
                  const n = r.kind === "MS" || r.kind === "WS" ? 1 : 2;
                  if (r.kind === "DEC" || locked || r.match?.status === "live" || r.match?.status === "final") {
                    const ps = side === "home" ? r.home_players : r.away_players;
                    return <span key={side} className="min-w-0 flex-1 truncate text-xs">{ps?.map(nameOf).join(" & ") ?? "–"}</span>;
                  }
                  return (
                    <span key={side} className="flex min-w-0 flex-1 gap-1">
                      {Array.from({ length: n }).map((_, i) => (
                        <select key={i} className={cx(small, "min-w-0 flex-1 py-1 text-xs")} value={lineup[side][r.no]?.[i] ?? ""}
                          onChange={(e) => { const cur = [...(lineup[side][r.no] ?? [])]; cur[i] = e.target.value; setLineup({ ...lineup, [side]: { ...lineup[side], [r.no]: cur } }); }}>
                          <option value="">{side === "home" ? "Home" : "Away"} player…</option>
                          {sq?.players.filter((p) => fits(r.kind, p.gender)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      ))}
                    </span>
                  );
                })}
                <span className="w-24 shrink-0 text-right">
                  {r.conceded ? <span className="text-xs text-warn">{r.conceded === "h" ? "Home" : "Away"} conceded</span>
                    : r.match ? <Link href={`/host/m/${r.match.id}`} className="score text-base font-bold text-brand">{r.match.sets.length ? r.match.sets.map((x) => x.join("-")).join(" ") : "Score →"}</Link>
                    : <span className="text-xs text-ink-3">Needs lineups</span>}
                </span>
                {!locked && r.kind !== "DEC" && !r.conceded && !(r.match && (r.match.status === "live" || r.match.status === "final")) && (
                  <span className="flex gap-1 text-[11px]">
                    <button type="button" className="text-ink-3 hover:text-warn" onClick={() => { if (window.confirm(`${home?.name} can't field rubber ${r.no}? It goes to ${away?.name} at the minimum margin.`)) void run("league_concede", { p_tie: tie.id, p_no: r.no, p_side: "home" }); }}>Home can&apos;t field</button>
                    <button type="button" className="text-ink-3 hover:text-warn" onClick={() => { if (window.confirm(`${away?.name} can't field rubber ${r.no}? It goes to ${home?.name} at the minimum margin.`)) void run("league_concede", { p_tie: tie.id, p_no: r.no, p_side: "away" }); }}>Away can&apos;t field</button>
                  </span>
                )}
              </div>
            ))}
          </div>
          {!locked && (
            <div className="flex flex-wrap gap-2">
              {(["home", "away"] as const).map((side) => (
                <Button key={side} variant="secondary" disabled={!!busy} onClick={() => void run("league_set_lineup", {
                  p_tie: tie.id, p_side: side,
                  p_lineup: Object.entries(lineup[side]).filter(([, ps]) => ps.filter(Boolean).length > 0).map(([no, ps]) => ({ no: Number(no), players: ps.filter(Boolean) })),
                })}>Save {side === "home" ? home?.name : away?.name} lineup</Button>
              ))}
            </div>
          )}
          {!locked && s.decider_needed && !tie.rubbers.some((r) => r.kind === "DEC") && (
            <div className="space-y-2 rounded-lg bg-warn-soft p-3">
              <p className="font-semibold text-warn">Level after the regular rubbers: play a decider (one game to 11), any two players a side.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["home", "away"] as const).map((side) => (
                  <div key={side} className="flex gap-1">
                    {[0, 1].map((i) => (
                      <select key={i} className={cx(small, "min-w-0 flex-1 text-xs")} value={dec[side][i]}
                        onChange={(e) => { const cur = [...dec[side]]; cur[i] = e.target.value; setDec({ ...dec, [side]: cur }); }}>
                        <option value="">{side === "home" ? home?.name : away?.name}…</option>
                        {(side === "home" ? home : away)?.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    ))}
                  </div>
                ))}
              </div>
              <Button disabled={!!busy || dec.home.some((x) => !x) || dec.away.some((x) => !x)}
                onClick={() => void run("league_add_decider", { p_tie: tie.id, p_home: dec.home, p_away: dec.away })}>Create the decider</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function LeagueAdmin({ tournamentId, categoryId, squads, ties, table, rubbers, startsOn, locked, decider }: {
  tournamentId: string; categoryId: string; squads: Squad[]; ties: Tie[]; table: TableRow[]; rubbers: string[]; startsOn: string; locked: boolean;
  decider?: { points: number; win_by: number; system: string | null; team: boolean };
}) {
  const { run, busy, error } = useRpc();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [fx, setFx] = useState({ double: false, first: startsOn, days: 7 });
  const rounds = [...new Set(ties.map((t) => t.round))].sort((a, b) => a - b);
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-2">Each tie: {rubbers.map((r, i) => rubberName(rubbers.map((k, j) => ({ no: j + 1, kind: k })), { no: i + 1, kind: r })).join(", ")}. All matches are played even once the tie is decided. Line-ups can be set here in advance, or picked at the court in the battle console.</p>
      {error && <Notice tone="danger">{error}</Notice>}
      {decider && <DeciderSettings categoryId={categoryId} rules={decider} system={decider.system} team={decider.team} locked={locked} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Table</p>
          <LeagueTable rows={table} />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Squads ({squads.length})</p>
            {!locked && editing === null && <button type="button" className="text-sm font-semibold text-brand" onClick={() => setEditing("new")}>+ Add a squad</button>}
          </div>
          {editing === "new" && <SquadEditor tournamentId={tournamentId} categoryId={categoryId} onDone={() => setEditing(null)} />}
          {squads.map((s) => editing === s.id
            ? <SquadEditor key={s.id} tournamentId={tournamentId} categoryId={categoryId} squad={s} onDone={() => setEditing(null)} />
            : (
              <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                <span className="font-semibold">{s.name}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-ink-3">{s.players.map((p) => p.name).join(", ") || "No players"}</span>
                {!locked && <>
                  <button type="button" className="text-xs font-semibold text-brand" onClick={() => setEditing(s.id)}>Edit</button>
                  <button type="button" className="text-xs text-ink-3 hover:text-danger" onClick={() => { if (window.confirm(`Delete ${s.name}?`)) void run("league_delete_squad", { p_squad: s.id }); }}>Delete</button>
                </>}
              </div>
            ))}
        </div>
      </div>
      {!locked && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-surface-2 p-3 text-sm">
          <Field label="First tie"><input type="date" className={small} value={fx.first} onChange={(e) => setFx({ ...fx, first: e.target.value })} /></Field>
          <Field label="Days between rounds"><input type="number" min={0} max={60} className={cx(small, "w-20")} value={fx.days} onChange={(e) => setFx({ ...fx, days: Number(e.target.value) || 0 })} /></Field>
          <label className="flex min-h-9 items-center gap-2"><input type="checkbox" checked={fx.double} onChange={(e) => setFx({ ...fx, double: e.target.checked })} /> Home and away</label>
          <Button variant="secondary" disabled={!!busy || squads.length < 2} onClick={() => {
            if (ties.length && !window.confirm("Replace ALL fixtures (including any loaded from a published schedule) with a new random round robin? Only possible before any results.")) return;
            void run("league_generate_fixtures", { p_category: categoryId, p_double: fx.double, p_first: fx.first, p_days: fx.days });
          }}>{ties.length ? "Redraw fixtures" : "Make fixtures"}</Button>
        </div>
      )}
      {rounds.map((r) => (
        <div key={r} className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Round {r}</p>
          {ties.filter((t) => t.round === r).map((t) => <TieCard key={t.id} tie={t} squads={squads} locked={locked} />)}
        </div>
      ))}
    </div>
  );
}

// ── plate / double elimination: the extra brackets ─────────────────────────
export type XbNode = { id: string; bracket: string; round: number; idx: number; label: string; entry_a: string | null; entry_b: string | null;
  a_bye: boolean; b_bye: boolean; match_id: string | null; winner_entry: string | null; needed: boolean };

export function ExtraBrackets({ nodes, names, matches, scoreBase }: {
  nodes: XbNode[]; names: Record<string, string>; matches: MatchRow[]; /** e.g. "/host/m/": adds a Score link */ scoreBase?: string;
}) {
  const groups: [string, string][] = [["plate", "Plate"], ["losers", "Losers' bracket"], ["final", "Grand final"], ["reset", "Grand final decider (only if the unbeaten team loses)"]];
  return (
    <div className="space-y-4">
      {groups.map(([b, title]) => {
        const ns = nodes.filter((n) => n.bracket === b && (n.needed || n.entry_a || n.entry_b)).sort((x, y) => x.round - y.round || x.idx - y.idx);
        if (!ns.length) return null;
        return (
          <div key={b} className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-3">{title}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {ns.map((n) => {
                const m = matches.find((x) => x.id === n.match_id);
                const side = (e: string | null, bye: boolean) => (e ? names[e] ?? "Team" : bye ? "Bye" : "To be decided");
                return (
                  <div key={n.id} className="rounded-lg border border-line px-3 py-2 text-sm">
                    <p className="text-[11px] text-ink-3">{n.label}</p>
                    {(["a", "b"] as const).map((s) => {
                      const e = s === "a" ? n.entry_a : n.entry_b;
                      return (
                        <p key={s} className={cx("flex justify-between gap-2", n.winner_entry && n.winner_entry === e ? "font-bold" : "")}>
                          <span className="truncate">{side(e, s === "a" ? n.a_bye : n.b_bye)}</span>
                          <span className="score">{m?.sets.map((x) => x[s === "a" ? 0 : 1]).join(" ")}</span>
                        </p>
                      );
                    })}
                    {m && scoreBase && m.status !== "final" && <Link href={`${scoreBase}${m.id}`} className="text-xs font-semibold text-brand">Score →</Link>}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

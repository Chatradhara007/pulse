/**
 * Scoring rules, mirroring the database (set_complete / group_standings in
 * supabase/migrations/20261002000200_live_scoring.sql and …300_draws.sql).
 * The database is the authority; this copy only lets screens recompute group
 * tables instantly from pushed scores without asking the server.
 */
import { bdTiebreak, isPb, pbGameComplete, pbLabel, pbRules, pbTiebreak, type PbMatch } from "@/lib/pickleball";
import { type MatchRow, SCORING_LABEL, type Scoring } from "@/lib/queries";

/** Full scoring rules of a category (mirrors scoring_rules() in the database). */
export interface Rules {
  sets: number;            // sets in the match (odd)
  games: number;           // games to win a set
  win_by: 1 | 2;
  tiebreak: boolean;
  tb_at: number;           // games each that trigger the tie-break
  tb_points: number;
  tb_golden?: boolean;     // tie-break level one point from the target (6-6 in a tie-break to 7): next point wins
  decider: "set" | "super";
  super_points: number;
  timed: boolean;
}

const BASE: Rules = { sets: 3, games: 6, win_by: 2, tiebreak: true, tb_at: 6, tb_points: 7, decider: "set", super_points: 10, timed: false };

export const PRESETS: Record<string, Rules> = {
  bo3: BASE,
  bo3_stb: { ...BASE, decider: "super" },
  one_set: { ...BASE, sets: 1 },
  pro_set: { ...BASE, sets: 1, games: 9, tb_at: 8 },
  timed: { ...BASE, sets: 1, tiebreak: false, timed: true },
};

/** A preset key or a JSON rules object (as stored) -> full rules. */
export function rulesOf(s: Scoring): Rules {
  if (isPb(s)) {            // pickleball: a "set" is a game, "games" are points
    const r = pbRules(s);
    return { ...BASE, sets: r.best_of, games: r.points, win_by: r.win_by, tiebreak: false, tb_at: r.points, decider: "set", timed: false };
  }
  if (s.startsWith("{")) {
    try { return { ...BASE, ...(JSON.parse(s) as Partial<Rules>) }; } catch { return BASE; }
  }
  return PRESETS[s] ?? BASE;
}

export function isPreset(s: Scoring) { return !s.startsWith("{"); }

/** Same rules, whatever their spelling? Used to show a custom set that equals a preset by its name. */
export function sameRules(a: Rules, b: Rules) {
  return (Object.keys(BASE) as (keyof Rules)[]).every((k) => a[k] === b[k]);
}

/** Plain-words summary, e.g. "Best of 3 · sets to 6 · tie-break to 7 at 6-6 · 3rd set super tie-break to 10". */
export function scoringLabel(s: Scoring): string {
  if (isPb(s)) return pbLabel(s);
  if (isPreset(s) && SCORING_LABEL[s]) return SCORING_LABEL[s];
  const r = rulesOf(s);
  if (r.timed) return "Free scoring (timed)";
  const parts = [r.sets === 1 ? "One set" : `Best of ${r.sets}`, `sets to ${r.games}`];
  if (r.win_by === 1) parts.push("win by 1");
  if (r.tiebreak) parts.push(`tie-break to ${r.tb_points} at ${r.tb_at}-${r.tb_at}${r.tb_golden ? ` (golden point at ${r.tb_points - 1}-${r.tb_points - 1})` : ""}`);
  if (r.sets > 1 && r.decider === "super") parts.push(`last set: super tie-break to ${r.super_points}`);
  return parts.join(" · ");
}

export function setsToWin(s: Scoring) {
  return Math.floor(rulesOf(s).sets / 2) + 1;
}

export function setComplete(s: Scoring, idx: number, a: number, b: number) {
  if (isPb(s)) return pbGameComplete(pbRules(s), idx, a, b);
  const r = rulesOf(s);
  const hi = Math.max(a, b), lo = Math.min(a, b);
  if (r.timed) return false;
  if (r.sets > 1 && idx === r.sets - 1 && r.decider === "super") return hi >= r.super_points && hi - lo >= 2;
  return (hi >= r.games && hi - lo >= r.win_by) || (r.tiebreak && hi === r.tb_at + 1 && lo === r.tb_at);
}

/** Sets won by each side. */
export function setsWon(m: Pick<MatchRow, "sets">, s: Scoring): [number, number] {
  let a = 0, b = 0;
  m.sets.forEach(([x, y], i) => {
    if (setComplete(s, i, x, y)) { if (x > y) a++; else b++; }
  });
  return [a, b];
}

export interface StandingRow {
  entryId: string;
  seed: number;
  played: number;
  won: number;
  lost: number;
  setsFor: number;
  setsAgainst: number;
  gamesFor: number;
  gamesAgainst: number;
  rank: number;
}

/** Group table: wins, then head-to-head among the teams level on wins, then
 *  set difference, game difference, games won, seed (same as group_standings
 *  in the database). A walkover counts as a straight-sets 6-0 win. */
export function groupTable(entries: { entryId: string; seed: number }[], matches: MatchRow[], scoring: Scoring): StandingRow[] {
  if (isPb(scoring)) return pbGroupTable(entries, matches, scoring);
  const t = new Map<string, StandingRow>(entries.map((e) => [e.entryId, {
    entryId: e.entryId, seed: e.seed, played: 0, won: 0, lost: 0, setsFor: 0, setsAgainst: 0, gamesFor: 0, gamesAgainst: 0, rank: 0,
  }]));
  for (const m of matches) {
    if (m.status !== "final" || m.result === "cancelled" || !m.entry_a || !m.entry_b) continue;
    const A = t.get(m.entry_a), B = t.get(m.entry_b);
    if (!A || !B) continue;
    let sa: number, sb: number, ga: number, gb: number;
    if (m.result === "walkover") {
      const need = setsToWin(scoring);
      sa = m.winner === "a" ? need : 0; sb = m.winner === "b" ? need : 0;
      const g = rulesOf(scoring).games;
      ga = m.winner === "a" ? g * need : 0; gb = m.winner === "b" ? g * need : 0;
    } else {
      [sa, sb] = setsWon(m, scoring);
      ga = m.games_a; gb = m.games_b;
    }
    A.played++; B.played++;
    if (m.winner === "a") { A.won++; B.lost++; } else if (m.winner === "b") { B.won++; A.lost++; }
    A.setsFor += sa; A.setsAgainst += sb; B.setsFor += sb; B.setsAgainst += sa;
    A.gamesFor += ga; A.gamesAgainst += gb; B.gamesFor += gb; B.gamesAgainst += ga;
  }
  // head-to-head: wins against the teams this one is level with on wins
  const h2h = new Map<string, number>();
  for (const r of t.values()) h2h.set(r.entryId, 0);
  for (const m of matches) {
    if (m.status !== "final" || m.result === "cancelled" || !m.entry_a || !m.entry_b || !m.winner) continue;
    const A = t.get(m.entry_a), B = t.get(m.entry_b);
    if (!A || !B || A.won !== B.won) continue;
    const w = m.winner === "a" ? A : B;
    h2h.set(w.entryId, (h2h.get(w.entryId) ?? 0) + 1);
  }
  const rows = [...t.values()].sort((x, y) =>
    y.won - x.won ||
    (h2h.get(y.entryId) ?? 0) - (h2h.get(x.entryId) ?? 0) ||
    (y.setsFor - y.setsAgainst) - (x.setsFor - x.setsAgainst) ||
    (y.gamesFor - y.gamesAgainst) - (x.gamesFor - x.gamesAgainst) ||
    y.gamesFor - x.gamesFor ||
    x.seed - y.seed);
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

/** Pickleball pool table (rulebook §7; badminton uses BWF order, see bdTiebreak): wins, then head-to-head when exactly two are
 *  level, point difference among the tied teams, pool difference, fewest conceded.
 *  setsFor/Against hold GAMES won/lost; gamesFor/Against hold POINTS. Walkovers and
 *  retirements count as wins but never as points. Same as pb_group_standings. */
export function pbGroupTable(entries: { entryId: string; seed: number }[], matches: MatchRow[], scoring: Scoring): StandingRow[] {
  const t = new Map<string, StandingRow>(entries.map((e) => [e.entryId, {
    entryId: e.entryId, seed: e.seed, played: 0, won: 0, lost: 0, setsFor: 0, setsAgainst: 0, gamesFor: 0, gamesAgainst: 0, rank: 0,
  }]));
  const ms: PbMatch[] = [];
  for (const m of matches) {
    if (m.status !== "final" || m.result === "cancelled" || !m.entry_a || !m.entry_b) continue;
    const A = t.get(m.entry_a), B = t.get(m.entry_b);
    if (!A || !B) continue;
    const rules = m.scoring ?? scoring;
    const [sa, sb] = setsWon(m, rules);
    const counts = m.result === "played";
    const pa = counts ? m.games_a : 0, pb = counts ? m.games_b : 0;
    A.played++; B.played++;
    if (m.winner === "a") { A.won++; B.lost++; } else if (m.winner === "b") { B.won++; A.lost++; }
    A.setsFor += sa; A.setsAgainst += sb; B.setsFor += sb; B.setsAgainst += sa;
    A.gamesFor += pa; A.gamesAgainst += pb; B.gamesFor += pb; B.gamesAgainst += pa;
    if (m.winner) ms.push({ a: m.entry_a, b: m.entry_b, w: m.winner, pa: m.games_a, pb: m.games_b, counts });
  }
  const rows = [...t.values()];
  const teams = rows.map((r) => ({ id: r.entryId, pf: r.gamesFor, pa: r.gamesAgainst, seed: r.seed, gf: r.setsFor, ga: r.setsAgainst }));
  const wins = [...new Set(rows.map((r) => r.won))].sort((x, y) => y - x);
  const tiebreak = pbRules(scoring).sport === "badminton" ? bdTiebreak : pbTiebreak;   // BWF ranks game difference first
  const order = wins.flatMap((w) => tiebreak(rows.filter((r) => r.won === w).sort((x, y) => x.seed - y.seed).map((r) => r.entryId), teams, ms));
  const out = order.map((id) => t.get(id)!);
  out.forEach((r, i) => (r.rank = i + 1));
  return out;
}

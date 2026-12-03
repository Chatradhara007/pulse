/**
 * Win-loss tables built from finished matches. Used wherever a rating would show
 * while ratings are hidden (lib/flags.ts), so pages lead with real numbers.
 */

export interface ResultMatch {
  winner: "a" | "b" | null;
  result: "played" | "walkover" | "retired" | "cancelled";
  sets: [number, number][];
  a1p: Ref | null;
  a2p: Ref | null;
  b1p: Ref | null;
  b2p: Ref | null;
}

type Ref = { id: string; full_name: string; gender?: "M" | "F" };

export interface ResultRow {
  id: string;
  name: string;
  gender: "M" | "F" | null;
  played: number;
  won: number;
  lost: number;
  gamesFor: number;
  gamesAgainst: number;
  winPct: number;      // 0-100
}

/** Light select for result tables: padel only, finished, with both teams' players. */
export const RESULT_SELECT =
  "winner, result, sets, a1p:players!matches_a1_fkey(id, full_name, gender), a2p:players!matches_a2_fkey(id, full_name, gender), " +
  "b1p:players!matches_b1_fkey(id, full_name, gender), b2p:players!matches_b2_fkey(id, full_name, gender), " +
  "tournaments!inner(sport, is_test)";

/**
 * One row per player. Walkovers and cancelled matches are left out (nothing was
 * played); retirements count, with the games played before the retirement.
 * Ranked by wins, then win rate, then game difference, then name.
 */
export function resultTable(matches: ResultMatch[], minPlayed = 1): ResultRow[] {
  const rows = new Map<string, ResultRow>();
  const add = (p: Ref | null, won: boolean, gf: number, ga: number) => {
    if (!p) return;
    const r = rows.get(p.id) ?? { id: p.id, name: p.full_name, gender: p.gender ?? null, played: 0, won: 0, lost: 0, gamesFor: 0, gamesAgainst: 0, winPct: 0 };
    r.played += 1;
    if (won) r.won += 1; else r.lost += 1;
    r.gamesFor += gf;
    r.gamesAgainst += ga;
    rows.set(p.id, r);
  };
  for (const m of matches) {
    if (!m.winner || m.result === "walkover" || m.result === "cancelled") continue;
    const ga = (m.sets ?? []).reduce((s, [a]) => s + a, 0);
    const gb = (m.sets ?? []).reduce((s, [, b]) => s + b, 0);
    for (const p of [m.a1p, m.a2p]) add(p, m.winner === "a", ga, gb);
    for (const p of [m.b1p, m.b2p]) add(p, m.winner === "b", gb, ga);
  }
  return [...rows.values()]
    .filter((r) => r.played >= minPlayed)
    .map((r) => ({ ...r, winPct: Math.round((r.won / r.played) * 100) }))
    .sort((x, y) =>
      y.won - x.won || y.winPct - x.winPct ||
      (y.gamesFor - y.gamesAgainst) - (x.gamesFor - x.gamesAgainst) || x.name.localeCompare(y.name));
}

/** A row of player_results() (20261203000400): the same totals, added up in the database. */
export interface ResultTotals {
  player_id: string; full_name: string; gender: string | null; played: number; won: number; lost: number; games_for: number; games_against: number;
}

/** resultTable's output from database totals: same rows, same order, without reading every match. */
export function resultTableFromTotals(totals: ResultTotals[], minPlayed = 1): ResultRow[] {
  return totals
    .filter((t) => t.played >= minPlayed)
    .map((t) => ({
      id: t.player_id, name: t.full_name, gender: (t.gender === "M" || t.gender === "F" ? t.gender : null) as ResultRow["gender"],
      played: t.played, won: t.won, lost: t.lost, gamesFor: t.games_for, gamesAgainst: t.games_against,
      winPct: Math.round((t.won / t.played) * 100),
    }))
    .sort((x, y) =>
      y.won - x.won || y.winPct - x.winPct ||
      (y.gamesFor - y.gamesAgainst) - (x.gamesFor - x.gamesAgainst) || x.name.localeCompare(y.name));
}

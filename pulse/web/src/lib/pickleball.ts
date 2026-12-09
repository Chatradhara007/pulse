/**
 * Pickleball rules, mirroring the database (pb_* in
 * supabase/migrations/20261018000100_pickleball.sql). The database is the
 * authority; this copy lets the scorer screen move instantly on every tap and
 * lets tables re-rank as scores arrive.
 *
 * A pickleball match is best of 1, 3 or 5 GAMES to 11, 15 or 21 points. Games
 * are stored where padel stores sets: sets = [[11, 9], [7, 11], …].
 *
 * Badminton runs on the same engine (20261203000100_badminton.sql): rally scoring,
 * 3 games to 21 with a cap of 30, the game winner serves first next game, no timeouts.
 */

export type PbSystem = "sideout" | "rally";

export interface PbRules {
  sport?: "pickleball" | "badminton";
  best_of: 1 | 3 | 5;
  points: number;          // to win a game
  win_by: 1 | 2;
  cap: number;             // 0 = none; first to `cap` wins whatever the margin
  decider_points: number;  // 0 = same as the others; else the last game goes to this
}

export interface PbLive {
  pb?: boolean;
  serving?: "a" | "b";
  server?: 1 | 2;
  firsts?: ("a" | "b")[];  // who served first in each game
  timeouts?: { a: number; b: number };
  singles?: boolean;       // one server; a side-out on every lost serve
}

export const PB_PRESETS: { key: string; label: string; use: string }[] = [
  { key: "pb_bo3_11", label: "Best of 3 games to 11", use: "The standard. Knockouts and finals." },
  { key: "pb_1_15", label: "One game to 15", use: "Pool play on a tight schedule." },
  { key: "pb_1_11", label: "One game to 11", use: "Quick pools or a big field." },
  { key: "pb_1_21", label: "One game to 21", use: "Big social draws and round robins." },
  { key: "pb_bo3_15", label: "Best of 3 games to 15", use: "Rally-scored events wanting a longer match." },
  { key: "pb_bo5_11", label: "Best of 5 games to 11", use: "Finals of a flagship event only." },
];

export const BD_PRESETS: { key: string; label: string; use: string }[] = [
  { key: "bd_bo3_21", label: "Best of 3 games to 21", use: "The BWF standard: win by 2, 30 wins at 29-all." },
  { key: "bd_1_21", label: "One game to 21", use: "Pools on a tight schedule." },
  { key: "bd_bo3_15", label: "Best of 3 games to 15", use: "Shorter matches: win by 2, 21 wins at 20-all." },
  { key: "bd_1_15", label: "One game to 15", use: "Quick pools or a big field." },
];
export const presetsFor = (sport: "pickleball" | "badminton") => (sport === "badminton" ? BD_PRESETS : PB_PRESETS);

const PRESET_RULES: Record<string, Partial<PbRules>> = {
  bd_bo3_21: { sport: "badminton", best_of: 3, points: 21, cap: 30 }, bd_1_21: { sport: "badminton", best_of: 1, points: 21, cap: 30 },
  bd_bo3_15: { sport: "badminton", best_of: 3, points: 15, cap: 21 }, bd_1_15: { sport: "badminton", best_of: 1, points: 15, cap: 21 },
  pb_bo3_11: { best_of: 3, points: 11 }, pb_1_11: { best_of: 1, points: 11 }, pb_1_15: { best_of: 1, points: 15 },
  pb_1_21: { best_of: 1, points: 21 }, pb_bo3_15: { best_of: 3, points: 15 }, pb_bo5_11: { best_of: 5, points: 11 },
};
const BASE: PbRules = { sport: "pickleball", best_of: 3, points: 11, win_by: 2, cap: 0, decider_points: 0 };

/** Is this scoring value pickleball rules (a pb_ preset or a rules object with sport: pickleball)? */
export function isPb(s: string | null | undefined): boolean {
  if (!s) return false;
  if (s.startsWith("pb_") || s.startsWith("bd_")) return true;
  if (!s.startsWith("{")) return false;
  try { const sp = (JSON.parse(s) as { sport?: string }).sport; return sp === "pickleball" || sp === "badminton"; } catch { return false; }
}

export function pbRules(s: string): PbRules {
  if (PRESET_RULES[s]) return { ...BASE, ...PRESET_RULES[s] };
  try {
    const j = JSON.parse(s) as Partial<PbRules>;
    return {
      sport: j.sport === "badminton" ? "badminton" : "pickleball",
      best_of: (j.best_of ?? BASE.best_of) as PbRules["best_of"], points: j.points ?? BASE.points,
      win_by: (j.win_by ?? BASE.win_by) as PbRules["win_by"], cap: j.cap ?? 0, decider_points: j.decider_points ?? 0,
    };
  } catch { return BASE; }
}

/** The rules as the value the database stores (a full rules object). */
export function pbJson(r: PbRules): string {
  return JSON.stringify({ ...r, sport: r.sport ?? "pickleball" });
}

export function pbTarget(r: PbRules, idx: number) {
  return r.decider_points > 0 && idx === r.best_of - 1 ? r.decider_points : r.points;
}

export function pbGameComplete(r: PbRules, idx: number, a: number, b: number) {
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi >= pbTarget(r, idx) && hi - lo >= r.win_by) || (r.cap > 0 && hi >= r.cap && hi > lo);
}

export const pbNeed = (r: PbRules) => Math.floor(r.best_of / 2) + 1;

export function pbGamesWon(r: PbRules, sets: [number, number][]): [number, number] {
  let a = 0, b = 0;
  sets.forEach(([x, y], i) => { if (pbGameComplete(r, i, x, y)) { if (x > y) a++; else b++; } });
  return [a, b];
}

/** "Best of 3 games to 11 · win by 2 · 3rd game to 9 · cap 15" */
export function pbLabel(s: string): string {
  const r = pbRules(s);
  const parts = [r.best_of === 1 ? `One game to ${r.points}` : `Best of ${r.best_of} games to ${r.points}`, `win by ${r.win_by}`];
  if (r.decider_points) parts.push(`deciding game to ${r.decider_points}`);
  if (r.cap) parts.push(r.sport === "badminton" ? `${r.cap} wins at ${r.cap - 1}-all` : `hard cap ${r.cap}`);
  return parts.join(" · ");
}

export const systemLabel = (s: PbSystem | null | undefined) => (s === "rally" ? "Rally scoring" : "Side-out scoring");

/** Score where both sides switch ends in a game (rulebook §4). */
export const switchAt = (points: number) => (points >= 21 ? 11 : points >= 15 ? 8 : 6);
export const timeoutsPerGame = (points: number) => (points >= 21 ? 3 : 2);

export function liveInit(r: PbRules, system: PbSystem, first: "a" | "b", firsts: ("a" | "b")[] = [], singles = false): PbLive {
  const k = r.sport === "badminton" ? 0 : timeoutsPerGame(r.points);   // badminton: intervals, no timeouts
  return { pb: true, serving: first, server: system === "rally" || singles ? 1 : 2, firsts: [...firsts, first], timeouts: { a: k, b: k },
           ...(singles ? { singles: true } : {}) };
}

/** One rally, exactly as pb_rally in the database. Returns null if the match is already decided. */
export function rally(r: PbRules, system: PbSystem, sets: [number, number][], live: PbLive, side: "a" | "b"):
  { sets: [number, number][]; live: PbLive } | null {
  let s = sets.length ? sets.map((x) => [...x] as [number, number]) : [[0, 0] as [number, number]];
  const singles = !!live.singles;
  let ls: PbLive = live.serving ? { ...live } : liveInit(r, system, "a", [], singles);
  const [wa0, wb0] = pbGamesWon(r, s);
  if (wa0 >= pbNeed(r) || wb0 >= pbNeed(r)) return null;
  const last = s.length - 1;
  let [a, b] = s[last]!;
  let serving = ls.serving!, server = ls.server ?? 1;
  if (system === "rally") {
    if (side === "a") a++; else b++;
    serving = side; server = 1;
  } else if (side === serving) {
    if (side === "a") a++; else b++;
  } else if (server === 1 && !singles) {
    server = 2;
  } else {
    serving = serving === "a" ? "b" : "a"; server = 1;
  }
  s[last] = [a, b];
  ls = { ...ls, serving, server: server as 1 | 2 };
  if (pbGameComplete(r, last, a, b)) {
    const [wa, wb] = pbGamesWon(r, s);
    if (wa < pbNeed(r) && wb < pbNeed(r)) {
      const nxt = r.sport === "badminton" ? (a > b ? "a" : "b")              // BWF: the game winner serves first
        : (ls.firsts?.[last] ?? "a") === "a" ? "b" : "a";
      s = [...s, [0, 0]];
      ls = liveInit(r, system, nxt, ls.firsts ?? [], singles);
    }
  }
  return { sets: s, live: ls };
}

/** The score call: side-out doubles "8-5-2", rally "8-5" (serving side first). */
export function scoreCall(system: PbSystem, sets: [number, number][], live: PbLive | null | undefined) {
  const cur = sets.length ? sets[sets.length - 1]! : [0, 0];
  const serving = live?.serving ?? "a";
  const mine = serving === "a" ? cur[0] : cur[1], theirs = serving === "a" ? cur[1] : cur[0];
  return system === "rally" || live?.singles ? `${mine}-${theirs}` : `${mine}-${theirs}-${live?.server ?? 2}`;
}

// ── pool ranking (rulebook §7.1) ──────────────────────────────────────────
export interface PbMatch { a: string; b: string; w: "a" | "b"; pa: number; pb: number; counts: boolean }
export interface PbTeam { id: string; pf: number; pa: number; seed: number; gf?: number; ga?: number }

/** Badminton (BWF): level on wins -> two: their match; three or more: game difference,
 *  then point difference; whenever two remain level, their match; then seed. Same as bd_tiebreak. */
export function bdTiebreak(ids: string[], teams: PbTeam[], ms: PbMatch[]): string[] {
  if (ids.length <= 1) return ids;
  if (ids.length === 2) {
    const among = ms.filter((m) => ids.includes(m.a) && ids.includes(m.b));
    const wins = (id: string) => among.filter((m) => (m.a === id && m.w === "a") || (m.b === id && m.w === "b")).length;
    const [x, y] = [wins(ids[0]!), wins(ids[1]!)];
    if (x > y) return ids;
    if (y > x) return [ids[1]!, ids[0]!];
  }
  const team = new Map(teams.map((t) => [t.id, t]));
  const crits: ((id: string) => number)[] = [
    (id) => (team.get(id)!.gf ?? 0) - (team.get(id)!.ga ?? 0),
    (id) => team.get(id)!.pf - team.get(id)!.pa,
  ];
  for (const key of crits) {
    const vals = new Map(ids.map((id) => [id, key(id)]));
    const distinct = [...new Set(vals.values())].sort((p, q) => q - p);
    if (distinct.length > 1) return distinct.flatMap((v) => bdTiebreak(ids.filter((id) => vals.get(id) === v), teams, ms));
  }
  return [...ids].sort((p, q) => team.get(p)!.seed - team.get(q)!.seed);
}

/** Order teams that are level on wins: head-to-head (exactly two), point difference
 *  among them only, pool difference, fewest conceded, seed. Same as pb_tiebreak. */
export function pbTiebreak(ids: string[], teams: PbTeam[], ms: PbMatch[]): string[] {
  if (ids.length <= 1) return ids;
  const among = ms.filter((m) => ids.includes(m.a) && ids.includes(m.b));
  if (ids.length === 2) {
    const wins = (id: string) => among.filter((m) => (m.a === id && m.w === "a") || (m.b === id && m.w === "b")).length;
    const [x, y] = [wins(ids[0]!), wins(ids[1]!)];
    if (x > y) return ids;
    if (y > x) return [ids[1]!, ids[0]!];
  }
  const team = new Map(teams.map((t) => [t.id, t]));
  const crits: ((id: string) => number)[] = [
    (id) => among.filter((m) => m.counts && (m.a === id || m.b === id)).reduce((s, m) => s + (m.a === id ? m.pa - m.pb : m.pb - m.pa), 0),
    (id) => (team.get(id)!.pf - team.get(id)!.pa),
    (id) => -team.get(id)!.pa,
  ];
  for (const key of crits) {
    const vals = new Map(ids.map((id) => [id, key(id)]));
    const distinct = [...new Set(vals.values())].sort((p, q) => q - p);
    if (distinct.length > 1) return distinct.flatMap((v) => pbTiebreak(ids.filter((id) => vals.get(id) === v), teams, ms));
  }
  return [...ids].sort((p, q) => team.get(p)!.seed - team.get(q)!.seed);
}

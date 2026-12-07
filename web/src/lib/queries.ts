/** Shared select shapes so every screen shows matches the same way. */

export const MATCH_SELECT = `
  id, tournament_id, category_id, stage, round_label, court, scheduled_at, played_on, status,
  sets, games_a, games_b, live_state, version, result, winner, result_note, scoring,
  video_url, void_reason, started_at, finished_at, entry_a, entry_b, draw_id, group_label, draw_round, bracket_node,
  a1p:players!matches_a1_fkey(id, full_name), a2p:players!matches_a2_fkey(id, full_name),
  b1p:players!matches_b1_fkey(id, full_name), b2p:players!matches_b2_fkey(id, full_name),
  tournament_categories(division, level, scoring),
  tournaments(id, name, sport)
` as const;

export interface PlayerRef { id: string; full_name: string }

export type MatchResult = "played" | "walkover" | "retired" | "cancelled";
/** A preset key (bo3, bo3_stb, one_set, pro_set, timed) or a JSON rules object. */
export type Scoring = string;

export interface MatchRow {
  id: string;
  tournament_id: string;
  category_id: string;
  stage: string;
  round_label: string;
  court: string;
  scheduled_at: string | null;
  played_on: string;
  status: "scheduled" | "live" | "final" | "voided";
  /** this match's own rules (knockout / final); null = the category's */
  scoring: Scoring | null;
  sets: [number, number][];
  games_a: number;
  games_b: number;
  live_state: { points?: string; serving?: "a" | "b" } | null;
  version: number;
  result: MatchResult;
  winner: "a" | "b" | null;
  result_note: string | null;
  video_url: string | null;
  void_reason: string | null;
  started_at: string | null;
  finished_at: string | null;
  entry_a: string | null;
  entry_b: string | null;
  draw_id: string | null;
  group_label: string | null;
  draw_round: number | null;
  bracket_node: string | null;
  a1p: PlayerRef; a2p: PlayerRef | null; b1p: PlayerRef; b2p: PlayerRef | null;   // a2p, b2p empty in singles
  tournament_categories: { division: "MD" | "WD" | "XD" | "OD" | "MS" | "WS"; level: "beginner" | "medium" | "pro"; scoring: Scoring } | null;
  tournaments: { id: string; name: string; sport: string } | null;
}

export const SCORING_LABEL: Record<string, string> = {
  bo3: "Best of 3 sets",
  bo3_stb: "2 sets + super tie-break",
  one_set: "One set to 6",
  pro_set: "Pro set to 9",
  timed: "Free scoring (Americano / timed)",
};

/** What a score broadcast carries (see broadcast_match in the database). */
export interface ScorePush {
  op: "INSERT" | "UPDATE" | "DELETE";
  id: string;
  tournament_id: string;
  status: MatchRow["status"];
  sets: [number, number][];
  games_a: number;
  games_b: number;
  live_state: MatchRow["live_state"];
  version: number;
  result: MatchResult;
  winner: "a" | "b" | null;
  court: string;
  round_label: string;
  scheduled_at: string | null;
  video_url: string | null;
  players: string[];
}

export const sortSets = (m: Pick<MatchRow, "sets">) =>
  (m.sets ?? []).map(([a, b], i) => ({ set_no: i + 1, games_a: a, games_b: b }));

export function winner(m: Pick<MatchRow, "status" | "winner">): "a" | "b" | null {
  return m.status === "final" ? m.winner : null;
}

export const RESULT_LABEL: Record<MatchResult, string | null> = {
  played: null,
  walkover: "Walkover",
  retired: "Retired",
  cancelled: "Not played",
};

type Sides = { a1p: PlayerRef; a2p: PlayerRef | null; b1p: PlayerRef; b2p: PlayerRef | null };
/** The players on one side (one in singles, two in doubles). */
export function sidePlayers(m: Sides, side: "a" | "b"): PlayerRef[] {
  return (side === "a" ? [m.a1p, m.a2p] : [m.b1p, m.b2p]).filter(Boolean) as PlayerRef[];
}
/** "Vijay & Likhitha" (doubles) or "Vijay" (singles); `fmt` shapes each name. */
export function sideName(m: Sides, side: "a" | "b", fmt: (n: string) => string = (n) => n): string {
  return sidePlayers(m, side).map((p) => fmt(p.full_name)).join(" & ");
}

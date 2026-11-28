import type { LadderChallenge, LadderPos, Rubber, SocialRow, Squad, TableRow, Tie, XbNode } from "@/app/host/t/[id]/pb-formats";
import type { MatchRow } from "@/lib/queries";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export const SOCIAL = ["americano", "mexicano"];
/** Formats that don't use the draw generator: they run their own rounds / challenges / fixtures. */
export const NO_DRAW = ["americano", "mexicano", "ladder", "league"];

export interface PbCatData {
  social?: SocialRow[];
  ladder?: { positions: LadderPos[]; challenges: LadderChallenge[]; mine: string | null };
  league?: { squads: Squad[]; ties: Tie[]; table: TableRow[] };
}

/** Everything the pickleball-only formats need, per category; plus the extra brackets per draw. */
export async function loadPbFormats(
  supabase: Client,
  cats: { id: string; format: string }[],
  drawIds: string[],
  ms: MatchRow[],
  names: Map<string, string>,
  signedIn = false,
): Promise<{ byCat: Record<string, PbCatData>; xb: Record<string, XbNode[]> }> {
  const byCat: Record<string, PbCatData> = {};
  const xb: Record<string, XbNode[]> = {};
  const jobs: Promise<void>[] = [];
  const matchById = new Map(ms.map((m) => [m.id, m]));

  for (const c of cats) {
    if (SOCIAL.includes(c.format)) {
      jobs.push((async () => {
        const { data } = await supabase.rpc("pb_social_standings", { p_category: c.id });
        byCat[c.id] = { social: (data ?? []) as SocialRow[] };
      })());
    } else if (c.format === "ladder") {
      jobs.push((async () => {
        const [pos, ch, mine] = await Promise.all([
          supabase.from("ladder_positions").select("entry_id, position").eq("category_id", c.id).order("position"),
          supabase.from("ladder_challenges").select("id, challenger, challenged, status, created_at, respond_by, match_id")
            .eq("category_id", c.id).order("created_at", { ascending: false }).limit(200),
          signedIn ? supabase.rpc("my_entry", { p_category: c.id }) : Promise.resolve({ data: null }),
        ]);
        byCat[c.id] = { ladder: {
          positions: ((pos.data ?? []) as { entry_id: string; position: number }[]).map((p) => ({ ...p, name: names.get(p.entry_id) ?? "Player" })),
          challenges: (ch.data ?? []) as LadderChallenge[],
          mine: (mine.data as string | null) ?? null,
        } };
      })());
    } else if (c.format === "league") {
      jobs.push((async () => {
        const [sq, ti, tb] = await Promise.all([
          supabase.from("squads").select("id, name, captain, squad_players(player_id, players(full_name, gender))").eq("category_id", c.id).order("name"),
          supabase.from("ties").select("id, round, home, away, scheduled_on, starts_at, court, tie_rubbers(no, kind, home_players, away_players, match_id, conceded)")
            .eq("category_id", c.id).order("round").order("starts_at", { nullsFirst: false }),
          supabase.rpc("league_table", { p_category: c.id }),
        ]);
        type SqRow = { id: string; name: string; captain: string | null; squad_players: { player_id: string; players: { full_name: string; gender: "M" | "F" } | null }[] };
        type TieRow = Omit<Tie, "rubbers" | "summary"> & { tie_rubbers: (Omit<Rubber, "match"> & { match_id: string | null })[] };
        const squads: Squad[] = ((sq.data ?? []) as unknown as SqRow[]).map((s) => ({
          id: s.id, name: s.name, captain: s.captain,
          players: s.squad_players.map((p) => ({ id: p.player_id, name: p.players?.full_name ?? "Player", gender: p.players?.gender ?? "M" }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        }));
        const rows = (ti.data ?? []) as unknown as TieRow[];
        const summaries = await Promise.all(rows.map((t) => supabase.rpc("league_tie_summary", { p_tie: t.id })));
        const ties: Tie[] = rows.map((t, i) => ({
          id: t.id, round: t.round, home: t.home, away: t.away, scheduled_on: t.scheduled_on, starts_at: t.starts_at ?? null, court: t.court ?? "",
          rubbers: [...t.tie_rubbers].sort((a, b) => a.no - b.no).map(({ match_id, ...r }) => ({ ...r, match: match_id ? matchById.get(match_id) ?? null : null })),
          summary: (summaries[i]?.data ?? { rubbers_home: 0, rubbers_away: 0, open: 0, decider_needed: false, winner: null }) as Tie["summary"],
        }));
        byCat[c.id] = { league: { squads, ties, table: (tb.data ?? []) as TableRow[] } };
      })());
    }
  }
  if (drawIds.length) {
    jobs.push((async () => {
      const { data } = await supabase.from("xb_nodes")
        .select("id, draw_id, bracket, round, idx, label, entry_a, entry_b, a_bye, b_bye, match_id, winner_entry, needed").in("draw_id", drawIds);
      for (const n of (data ?? []) as (XbNode & { draw_id: string })[]) (xb[n.draw_id] ??= []).push(n);
    })());
  }
  await Promise.all(jobs);
  return { byCat, xb };
}

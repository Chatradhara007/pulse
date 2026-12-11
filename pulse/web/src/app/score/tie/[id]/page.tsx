import { notFound } from "next/navigation";
import { NotAllowed } from "@/components/not-allowed";
import { PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { pbRules } from "@/lib/pickleball";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { tieWhen } from "@/lib/league";
import { Battle, type BattleData } from "./battle";

export const metadata = { title: "Battle" };

/** A league battle at the court: the volunteer reveals each line-up, then scores it. */
export default async function BattlePage({ params }: PageProps<"/score/tie/[id]">) {
  const { id } = await params;
  const me = await getWhoami();
  if (!me.signed_in) return <NotAllowed role="host" signedIn={false} />;
  const supabase = await createClient();
  const { data: tie } = await supabase.from("ties")
    .select("id, round, home, away, scheduled_on, starts_at, court, category_id, tie_rubbers(no, kind, home_players, away_players, match_id, conceded)")
    .eq("id", id).maybeSingle();
  if (!tie) notFound();
  const x = tie as unknown as {
    id: string; round: number; home: string; away: string; scheduled_on: string | null; starts_at: string | null; court: string; category_id: string;
    tie_rubbers: { no: number; kind: string; home_players: string[] | null; away_players: string[] | null; match_id: string | null; conceded: "h" | "a" | null }[];
  };
  const matchIds = x.tie_rubbers.map((r) => r.match_id).filter((m): m is string => !!m);
  const [{ data: cat }, { data: squads }, { data: ms }, { data: summary }, { data: access }] = await Promise.all([
    supabase.from("tournament_categories")
      .select("id, scoring, league_decider_rules, league_decider_system, league_decider_team, tournaments(id, name, status, pb_system, host_user)")
      .eq("id", x.category_id).single(),
    supabase.from("squads").select("id, name, captain, squad_players(player_id, players(full_name, gender))").in("id", [x.home, x.away]),
    matchIds.length ? supabase.from("matches").select(MATCH_SELECT).in("id", matchIds) : Promise.resolve({ data: [] }),
    supabase.rpc("league_tie_summary", { p_tie: id }),
    supabase.rpc("league_tie_access", { p_tie: id }),
  ]);
  const c = cat as unknown as {
    scoring: string; league_decider_rules: string | null; league_decider_system: string | null; league_decider_team: boolean;
    tournaments: { id: string; name: string; status: string; pb_system: string | null; host_user: string };
  };
  type SqRow = { id: string; name: string; captain: string | null; squad_players: { player_id: string; players: { full_name: string; gender: "M" | "F" } | null }[] };
  const sq = (sid: string) => {
    const s = ((squads ?? []) as unknown as SqRow[]).find((q) => q.id === sid);
    return {
      id: sid, name: s?.name ?? "Squad", captain: s?.captain ?? null,
      players: (s?.squad_players ?? []).map((p) => ({ id: p.player_id, name: p.players?.full_name ?? "Player", gender: p.players?.gender ?? "M" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  };
  const matchById = new Map(((ms ?? []) as unknown as MatchRow[]).map((m) => [m.id, m]));
  const dec = c.league_decider_rules ? pbRules(c.league_decider_rules) : { points: 11, win_by: 2 };
  const data: BattleData = {
    id: x.id, round: x.round, court: x.court, when: tieWhen(x),
    tournament: { id: c.tournaments.id, name: c.tournaments.name, status: c.tournaments.status },
    home: sq(x.home), away: sq(x.away),
    rubbers: [...x.tie_rubbers].sort((a, b) => a.no - b.no).map(({ match_id, ...r }) => ({ ...r, match: match_id ? matchById.get(match_id) ?? null : null })),
    summary: (summary ?? { rubbers_home: 0, rubbers_away: 0, open: 0, decider_needed: false, winner: null }) as BattleData["summary"],
    rules: pbRules(c.scoring),
    decider: { points: dec.points, win_by: dec.win_by, system: c.league_decider_system ?? c.tournaments.pb_system ?? "sideout", team: c.league_decider_team },
    canRun: !!access,
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader back={{ href: "/score", label: "My matches" }} title={`${data.home.name} v ${data.away.name}`}
        sub={[c.tournaments.name, `Matchday ${x.round}`, data.when, x.court].filter(Boolean).join(" · ")} />
      <Battle data={data} />
    </div>
  );
}

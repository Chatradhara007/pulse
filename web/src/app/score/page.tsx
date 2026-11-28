import { NotAllowed } from "@/components/not-allowed";
import { ScorerMatchList } from "@/components/scorer-match-list";
import { Empty, PageHeader, Pill, Section } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { categoryLabel } from "@/lib/format";
import { MATCH_SELECT, type MatchRow, sideName } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { tieWhen } from "@/lib/league";

export const metadata = { title: "Scoring" };

/** For volunteers/referees a host made Scorer: the matches they may score. */
export default async function ScorerHome() {
  const me = await getWhoami();
  // any signed-in volunteer may open this; it simply lists nothing if they have no matches left
  if (!me.signed_in) return <NotAllowed role="host" signedIn={false} />;
  const supabase = await createClient();
  const { data: grants } = await supabase.from("tournament_scorers")
    .select("tournament_id, match_ids, courts, tournaments(id, name, status)").eq("email", me.email ?? "");
  const rows = (grants ?? []) as unknown as { tournament_id: string; match_ids: string[]; courts: string[]; tournaments: { id: string; name: string; status: string } }[];

  const sections = await Promise.all(rows.map(async (g) => {
    const { data } = await supabase.from("matches").select(MATCH_SELECT).eq("tournament_id", g.tournament_id)
      .in("status", ["scheduled", "live", "final"]).order("scheduled_at", { nullsFirst: false }).limit(500);
    // same rule as the database (scorer_covers): listed matches + matches on listed courts; nothing listed = all
    const everything = !g.match_ids.length && !g.courts.length;
    const mine = ((data ?? []) as unknown as MatchRow[])
      .filter((m) => everything || g.match_ids.includes(m.id) || (!!m.court && g.courts.includes(m.court)));
    // league battles: the volunteer picks each line-up at the court, so a battle has no matches until then
    const { data: tieRows } = await supabase.from("ties")
      .select("id, round, home, away, starts_at, scheduled_on, court, tournament_categories!inner(tournament_id)")
      .eq("tournament_categories.tournament_id", g.tournament_id).order("starts_at", { nullsFirst: false }).limit(200);
    type T = { id: string; round: number; home: string; away: string; starts_at: string | null; scheduled_on: string | null; court: string };
    const ties = ((tieRows ?? []) as unknown as T[])
      .filter((x) => !g.match_ids.length && (!g.courts.length || (!!x.court && g.courts.includes(x.court))));
    const sqIds = [...new Set(ties.flatMap((x) => [x.home, x.away]))];
    const { data: sq } = sqIds.length ? await supabase.from("squads").select("id, name").in("id", sqIds) : { data: [] };
    const sqName = new Map(((sq ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const battles = ties.map((x) => ({ ...x, homeName: sqName.get(x.home) ?? "Squad", awayName: sqName.get(x.away) ?? "Squad",
      today: (x.starts_at ? new Date(x.starts_at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : x.scheduled_on) === today }));
    return { g, matches: battles.length ? mine.filter((m) => m.stage !== "league") : mine, battles };
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Scoring" sub="Matches you've been asked to score. Scoring opens when the host starts the event." />
      {!sections.length && <Empty title="No events to score">A host adds you as a scorer with this Gmail ({me.email}).</Empty>}
      {sections.map(({ g, matches, battles }) => (
        <Section key={g.tournament_id} title={g.tournaments.name}>
          {g.courts.length > 0 && <p className="text-sm text-ink-2">You&apos;re scoring {g.courts.join(" and ")}. The next match on your court appears here when the last one finishes.</p>}
          {g.tournaments.status !== "live" && <Pill>Not live yet: scoring opens when the host starts it</Pill>}
          {battles.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Battles: open one, pick each line-up at the court, then score it</p>
              {[...battles.filter((b) => b.today), ...battles.filter((b) => !b.today)].slice(0, 12).map((b) => (
                <Link key={b.id} href={`/score/tie/${b.id}`}
                  className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm hover:border-brand ${b.today ? "border-brand/50 bg-surface" : "border-line"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{b.homeName} <span className="text-ink-3">v</span> {b.awayName}</span>
                    <span className="block text-xs text-ink-3">{[`Matchday ${b.round}`, tieWhen(b), b.court].filter(Boolean).join(" · ")}</span>
                  </span>
                  {b.today && <Pill tone="brand">Today</Pill>}
                  <span className="text-brand" aria-hidden>→</span>
                </Link>
              ))}
            </div>
          )}
          <ScorerMatchList matches={matches.map((m) => ({
            id: m.id, court: m.court, scheduledAt: m.scheduled_at, status: m.status,
            score: (m.sets ?? []).map((x) => x.join("-")).join(", "),
            group: m.tournament_categories ? (m.tournament_categories.division === "XD" ? "mixed" : m.tournament_categories.level) : null,
            a: sideName(m, "a"), b: sideName(m, "b"),
            label: [m.tournament_categories ? categoryLabel(m.tournament_categories.division, m.tournament_categories.level) : "", m.round_label].filter(Boolean).join(" · "),
          }))} />
        </Section>
      ))}
    </div>
  );
}

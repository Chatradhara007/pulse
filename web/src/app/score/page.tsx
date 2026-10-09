import Link from "next/link";
import { NotAllowed } from "@/components/not-allowed";
import { Card, Empty, LiveBadge, PageHeader, Pill, Section } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { fmtTime } from "@/lib/format";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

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
      .in("status", ["scheduled", "live"]).order("scheduled_at", { nullsFirst: false }).limit(500);
    // same rule as the database (scorer_covers): listed matches + matches on listed courts; nothing listed = all
    const everything = !g.match_ids.length && !g.courts.length;
    const mine = ((data ?? []) as unknown as MatchRow[])
      .filter((m) => everything || g.match_ids.includes(m.id) || (!!m.court && g.courts.includes(m.court)));
    return { g, matches: mine };
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Scoring" sub="Matches you've been asked to score. Scoring opens when the host starts the event." />
      {!sections.length && <Empty title="No events to score">A host adds you as a scorer with this Gmail ({me.email}).</Empty>}
      {sections.map(({ g, matches }) => (
        <Section key={g.tournament_id} title={g.tournaments.name}>
          {g.courts.length > 0 && <p className="text-sm text-ink-2">You&apos;re scoring {g.courts.join(" and ")}. The next match on your court appears here when the last one finishes.</p>}
          {g.tournaments.status !== "live" && <Pill>Not live yet: scoring opens when the host starts it</Pill>}
          <Card className="divide-y divide-line">
            {matches.map((m) => (
              <Link key={m.id} href={`/host/m/${m.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-surface-2">
                <span className="w-20 shrink-0 text-ink-3">{m.court || "—"}{m.scheduled_at ? ` · ${fmtTime(m.scheduled_at)}` : ""}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{m.a1p.full_name} & {m.a2p.full_name} v {m.b1p.full_name} & {m.b2p.full_name}</span>
                {m.status === "live" ? <LiveBadge /> : <span className="text-brand">Score →</span>}
              </Link>
            ))}
            {!matches.length && <p className="px-4 py-4 text-sm text-ink-2">No matches left to score.</p>}
          </Card>
        </Section>
      ))}
    </div>
  );
}

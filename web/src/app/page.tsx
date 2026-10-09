import Link from "next/link";
import { LiveMatches } from "@/components/live-matches";
import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import { Avatar, ButtonLink, Card, Empty, LevelBadge, Section } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { fmtRating, type Level } from "@/lib/format";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export default async function Home() {
  const supabase = await createClient();
  const me = await getWhoami();
  const today = new Date().toISOString().slice(0, 10);

  const [live, upcoming, recent, top] = await Promise.all([
    supabase.from("matches").select(MATCH_SELECT).eq("status", "live").limit(20),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).in("status", ["open", "closed", "live"])
      .gte("ends_on", today).order("starts_on").limit(6),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).in("status", ["completed", "submitted"])
      .order("starts_on", { ascending: false }).limit(4),
    supabase.from("current_ratings")
      .select("player_id, rating, sd, players!player_ratings_player_id_fkey(full_name, gender)")
      .order("rating", { ascending: false }).limit(40),
  ]);

  type TopRow = { player_id: string; rating: number; sd: number; players: { full_name: string; gender: "M" | "F" } };
  const topRows = (top.data ?? []) as unknown as TopRow[];
  const topMen = topRows.filter((r) => r.players?.gender === "M").slice(0, 5);
  const topWomen = topRows.filter((r) => r.players?.gender === "F").slice(0, 5);

  return (
    <div className="space-y-8">
      <section className="overflow-hidden rounded-3xl bg-brand px-5 py-7 text-brand-ink md:px-8 md:py-10">
        <p className="text-xs font-bold uppercase tracking-[0.2em] opacity-80">Hyderabad padel</p>
        <h1 className="mt-2 max-w-xl text-3xl font-black leading-tight tracking-tight md:text-4xl">
          One fair rating. The right category, every time.
        </h1>
        <p className="mt-3 max-w-xl text-[15px] opacity-90">
          Your PULSE rating comes only from real match results, so strong players play Advanced and beginners get fair draws.
          Follow live scores and every player&apos;s history.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <ButtonLink href="/tournaments" className="bg-ball text-[#10200b] hover:opacity-90">Find a tournament</ButtonLink>
          {me.is_host && (
            <ButtonLink href="/host/new" variant="secondary" className="!border-white/40 !bg-transparent !text-white hover:!bg-white/10">
              + New tournament
            </ButtonLink>
          )}
          {!me.signed_in && (
            <ButtonLink href="/login" variant="secondary" className="!border-white/40 !bg-transparent !text-white hover:!bg-white/10">
              Sign in with Google
            </ButtonLink>
          )}
        </div>
      </section>

      <Section title="Live now">
        <LiveMatches initial={(live.data ?? []) as unknown as MatchRow[]} scope={{ kind: "live" }} showTournament
          empty={{ title: "Nothing live right now", body: "When a host starts scoring, matches appear here and update by themselves." }} />
      </Section>

      <Section title="Upcoming" action={<Link href="/tournaments" className="text-sm font-semibold text-brand">All tournaments</Link>}>
        {upcoming.data?.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(upcoming.data as TournamentRow[]).map((t) => <TournamentCard key={t.id} t={t} />)}
          </div>
        ) : <Empty title="No upcoming tournaments yet" />}
      </Section>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        {([["Top men", topMen, "MD"], ["Top women", topWomen, "WD"]] as const).map(([title, rows, div]) => (
          <Section key={title} title={title}
            action={<Link href={`/leaderboard?d=${div}`} className="text-sm font-semibold text-brand">Leaderboard</Link>}>
            <Card className="divide-y divide-line">
              {rows.length ? rows.map((r, i) => (
                <Link key={r.player_id} href={`/players/${r.player_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="w-5 text-sm font-bold text-ink-3 tabular">{i + 1}</span>
                  <Avatar name={r.players.full_name} size={34} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{r.players.full_name}</span>
                  <span className="font-black tabular">{fmtRating(r.rating)}</span>
                </Link>
              )) : <p className="px-4 py-6 text-sm text-ink-2">No ratings yet.</p>}
            </Card>
          </Section>
        ))}
      </div>

      <Section title="Recent results">
        {recent.data?.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(recent.data as TournamentRow[]).map((t) => <TournamentCard key={t.id} t={t} />)}
          </div>
        ) : <Empty title="No results yet" />}
      </Section>

      <Card className="p-5">
        <h2 className="font-bold">How the rating works</h2>
        <ul className="mt-2 space-y-1.5 text-sm text-ink-2">
          <li>• Ratings run from 1 to 10. A 1-point gap between two pairs means the stronger pair should win about 65% of games.</li>
          <li>• Every game counts, and beating strong opponents counts more. Nobody can set a rating by hand.</li>
          <li>• Categories follow your rating: <LevelBadge level={"pro" as Level} /> players play Pro, and you can always play up, never down.</li>
          <li>• New players start unrated with a wide range that narrows as they play.</li>
        </ul>
      </Card>
    </div>
  );
}

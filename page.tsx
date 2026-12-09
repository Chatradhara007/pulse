import Link from "next/link";
import { LiveMatches } from "@/components/live-matches";
import { GettingStarted } from "@/components/getting-started";
import { RallyHero } from "@/components/rally-game";
import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import {
  ButtonLink, Section,
} from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { asSport, SPORT_LABEL, SPORTS } from "@/lib/sports";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { cachedPublic } from "@/lib/public-cache";

type Sb = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createPublicClient>;

async function loadHomeLists(supabase: Sb, today: string) {
  const [live, liveEvents, upcoming] = await Promise.all([
    supabase.from("matches").select(MATCH_SELECT).eq("status", "live").limit(20),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).eq("status", "live").eq("is_test", false).order("starts_on").limit(6),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).in("status", ["open", "closed"]).eq("is_test", false)
      .gte("ends_on", today).order("starts_on").limit(2),
  ]);
  const err = live.error ?? liveEvents.error ?? upcoming.error;
  if (err) throw err;
  // A live event with no matches yet (a league before its first match day) isn't "on now" for the public.
  const liveRows = (liveEvents.data ?? []) as TournamentRow[];
  const { data: liveMatchIds, error } = liveRows.length
    ? await supabase.from("matches").select("tournament_id").in("tournament_id", liveRows.map((t) => t.id)).neq("status", "voided").limit(2000)
    : { data: [] as { tournament_id: string }[], error: null };
  if (error) throw error;
  const withMatches = new Set((liveMatchIds ?? []).map((m) => m.tournament_id));
  return {
    live: { data: (live.data ?? []) as unknown as MatchRow[] },
    onNow: liveRows.filter((t) => withMatches.has(t.id)),
    upcomingRows: (upcoming.data ?? []) as TournamentRow[],
  };
}

const homeLists = (today: string) => cachedPublic(["home", today], 15, (sb) => loadHomeLists(sb, today));

export default async function Home({ searchParams }: { searchParams: Promise<{ sport?: string }> }) {
  const today = new Date().toISOString().slice(0, 10);
  // who you are and the public lists load together; the lists are shared and cached for 15 s
  const [sport, me, lists] = await Promise.all([
    searchParams.then((sp) => asSport(sp.sport)),
    getWhoami(),
    homeLists(today).catch(() => null),
  ]);
  const { live, onNow, upcomingRows } = lists ?? (await loadHomeLists(await createClient(), today));

  return (
    <div className="space-y-10 md:space-y-12">
      {/* hero */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface">
        <RallyHero className="absolute hidden md:block -right-6 -bottom-16 h-[300px] w-[164px] text-brand opacity-[0.14] transition-opacity hover:opacity-30 md:right-10 md:h-[380px] md:w-[208px]" />
        <div className="pointer-events-none relative px-5 py-8 md:px-10 md:py-14">
          <div className="space-y-5">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink-3">Hyderabad padel</p>
            <h1 className="max-w-lg text-balance text-[clamp(28px,9vw,34px)] font-bold leading-[1.05] tracking-tight md:text-[52px]">Every court. Every point. Live.</h1>
            <div className="pointer-events-auto flex flex-wrap gap-2 [&>a]:max-w-full">
              <ButtonLink href="/tournaments">Find a tournament</ButtonLink>
              {me.is_host ? <ButtonLink href="/host/new" variant="secondary">+ New tournament</ButtonLink>
                : null}
            </div>
          </div>
        </div>
      </section>

      <GettingStarted signedIn={me.signed_in} hasProfile={!!me.player_id} />

      <Section title="Live now">
        <div className="mb-4 flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1 [scrollbar-width:none] sm:inline-flex" role="tablist" aria-label="Sport">
          {([[null, "All"], ...SPORTS.map((k) => [k, SPORT_LABEL[k]] as const)] as const).map(([k, label]) => (
            <Link key={label} href={k ? `/?sport=${k}` : "/"} scroll={false} role="tab" aria-selected={sport === k}
              className={`inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition ${sport === k ? "bg-ink text-bg" : "text-ink-2 hover:text-ink"}`}>{label}</Link>
          ))}
        </div>
        <LiveMatches key={sport ?? "all"} initial={(live.data ?? []) as unknown as MatchRow[]} scope={{ kind: "live" }} showTournament sport={sport}
          empty={{ title: `No ${sport ? SPORT_LABEL[sport] + " " : ""}matches live right now`, body: "This list fills in by itself the moment a match starts. No need to refresh." }} />
      </Section>

      {onNow.length > 0 && (
        <Section title="Happening now">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{onNow.map((t, i) => <TournamentCard key={t.id} t={t} index={i} />)}</div>
        </Section>
      )}
      <Section title="Upcoming tournaments" action={<Link href="/tournaments" className="text-sm font-semibold text-brand">See all</Link>}>
        {upcomingRows.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {upcomingRows.map((t, i) => <TournamentCard key={t.id} t={t} showSport index={i} />)}
          </div>
        ) : (
          <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-2">No tournaments open for registration yet. New events show up here as soon as a host opens them.</p>
        )}
      </Section>

    </div>
  );
}

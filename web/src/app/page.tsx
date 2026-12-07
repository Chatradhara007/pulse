import Link from "next/link";
import { LiveMatches } from "@/components/live-matches";
import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import {
  ButtonLink, CourtGraphic, Icon, ICONS, LiveBadge, Pill, Section, StatStrip,
} from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { fmtDateRange, plural, STATUS_LABEL } from "@/lib/format";
import { asSport, SPORT_LABEL, SPORTS } from "@/lib/sports";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export default async function Home({ searchParams }: { searchParams: Promise<{ sport?: string }> }) {
  const sport = asSport((await searchParams).sport);
  const supabase = await createClient();
  const me = await getWhoami();
  const today = new Date().toISOString().slice(0, 10);

  const [live, liveEvents, upcoming, players, played, events] = await Promise.all([
    supabase.from("matches").select(MATCH_SELECT).eq("status", "live").limit(20),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).eq("status", "live").eq("is_test", false).order("starts_on").limit(6),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).in("status", ["open", "closed"]).eq("is_test", false)
      .gte("ends_on", today).order("starts_on").limit(1),
    supabase.from("players").select("id", { count: "exact", head: true }).is("merged_into", null).is("removed_at", null),
    supabase.from("matches").select("id", { count: "exact", head: true }).eq("status", "final"),
    supabase.from("tournaments").select("id", { count: "exact", head: true }).in("status", ["live", "completed", "submitted"]).eq("is_test", false),
  ]);

  // A live event with no matches yet (a league before its first match day) isn't "on now" for the public.
  const liveRows = (liveEvents.data ?? []) as TournamentRow[];
  const { data: liveMatchIds } = liveRows.length
    ? await supabase.from("matches").select("tournament_id").in("tournament_id", liveRows.map((t) => t.id)).neq("status", "voided").limit(2000)
    : { data: [] as { tournament_id: string }[] };
  const withMatches = new Set((liveMatchIds ?? []).map((m) => m.tournament_id));
  const onNow = liveRows.filter((t) => withMatches.has(t.id));
  const upcomingRows = (upcoming.data ?? []) as TournamentRow[];
  const featured = onNow[0] ?? upcomingRows[0] ?? null;

  return (
    <div className="space-y-10 md:space-y-12">
      {/* hero */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface">
        <CourtGraphic className="pointer-events-none absolute -right-6 -bottom-16 h-[300px] text-brand opacity-[0.12] md:right-6 md:h-[380px]" />
        <div className="relative grid gap-8 px-5 py-8 md:grid-cols-[1.15fr_1fr] md:items-center md:px-10 md:py-12">
          <div className="space-y-5">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink-3">Hyderabad padel</p>
            <h1 className="max-w-lg text-[34px] font-bold leading-[1.05] tracking-tight md:text-[52px]">Every court. Every point. Live.</h1>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/tournaments">Find a tournament</ButtonLink>
              {me.is_host ? <ButtonLink href="/host/new" variant="secondary">+ New tournament</ButtonLink>
                : !me.signed_in ? <ButtonLink href="/login" variant="secondary">Sign in</ButtonLink> : null}
            </div>
          </div>
          {featured && <FeaturedEvent t={featured} live={featured.status === "live"} />}
        </div>
      </section>

      <StatStrip items={[
        { label: "Players", value: players.count ?? 0 },
        { label: "Matches scored", value: played.count ?? 0 },
        { label: "Events run", value: events.count ?? 0 },
        { label: "Live now", value: <span className={(live.data?.length ?? 0) > 0 ? "text-live" : undefined}>{live.data?.length ?? 0}</span> },
      ]} />

      <Section title="Live now" eyebrow={<span className="inline-flex items-center gap-1.5 text-live"><span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-live" />Updates automatically</span>}>
        <div className="mb-4 inline-flex gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Sport">
          {([[null, "All sports"], ...SPORTS.map((k) => [k, SPORT_LABEL[k]] as const)] as const).map(([k, label]) => (
            <Link key={label} href={k ? `/?sport=${k}` : "/"} scroll={false} role="tab" aria-selected={sport === k}
              className={`inline-flex min-h-9 items-center rounded-lg px-4 text-sm font-semibold transition ${sport === k ? "bg-ink text-bg" : "text-ink-2 hover:text-ink"}`}>{label}</Link>
          ))}
        </div>
        <LiveMatches key={sport ?? "all"} initial={(live.data ?? []) as unknown as MatchRow[]} scope={{ kind: "live" }} showTournament sport={sport}
          empty={{ title: `No ${sport ? SPORT_LABEL[sport] + " " : ""}matches live right now`, body: "This list fills in by itself the moment a match starts. No need to refresh." }} />
      </Section>

      {onNow.length > 1 && (
        <Section title="Happening now">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{onNow.slice(1).map((t) => <TournamentCard key={t.id} t={t} />)}</div>
        </Section>
      )}
    </div>
  );
}

function FeaturedEvent({ t, live }: { t: TournamentRow; live: boolean }) {
  const cats = t.tournament_categories?.length ?? 0;
  return (
    <Link href={`/tournaments/${t.id}`}
      className="group block rounded-2xl border border-line bg-bg/60 p-5 backdrop-blur transition hover:border-brand/60">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">{live ? "On now" : "Next up"}</p>
        {live ? <LiveBadge /> : <Pill tone={t.status === "open" ? "brand" : "neutral"}>{STATUS_LABEL[t.status]}</Pill>}
      </div>
      <p className="mt-3 text-2xl font-bold leading-tight tracking-tight">{t.name}</p>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-2">
        <Icon d={ICONS.calendar} className="h-4 w-4" />{fmtDateRange(t.starts_on, t.ends_on)} · {t.venue || "Hyderabad"}
      </p>
      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm text-ink-3">{plural(cats, "category", "categories")}</span>
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand">
          {live ? "Follow live" : t.status === "open" ? "Register" : "View event"}
          <Icon d={ICONS.arrow} className="h-4 w-4 transition group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}

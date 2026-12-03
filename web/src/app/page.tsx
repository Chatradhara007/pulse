import Link from "next/link";
import { LiveMatches } from "@/components/live-matches";
import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import {
  Avatar, ButtonLink, Card, CourtGraphic, Empty, Icon, ICONS, LiveBadge, Pill, Section, SectionLink, StatStrip,
} from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { RATINGS_PUBLIC } from "@/lib/flags";
import { fmtDateRange, fmtRating, plural, STATUS_LABEL } from "@/lib/format";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { type ResultRow, type ResultTotals, resultTableFromTotals } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";

type TopRow = { id: string; name: string; value: string; sub: string };

export default async function Home() {
  const supabase = await createClient();
  const me = await getWhoami();
  const today = new Date().toISOString().slice(0, 10);

  const [live, liveEvents, upcoming, recent, players, played, events] = await Promise.all([
    supabase.from("matches").select(MATCH_SELECT).eq("status", "live").limit(20),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).eq("status", "live").eq("is_test", false).order("starts_on").limit(6),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).in("status", ["open", "closed"]).eq("is_test", false)
      .gte("ends_on", today).order("starts_on").limit(6),
    supabase.from("tournaments").select(TOURNAMENT_SELECT).in("status", ["completed", "submitted"]).eq("is_test", false)
      .order("starts_on", { ascending: false }).limit(4),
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

  const rated = RATINGS_PUBLIC;
  const [topMen, topWomen] = rated ? await topByRating(supabase) : await topByResults(supabase);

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

      {(live.data?.length ?? 0) > 0 && (
        <Section title="Live now" eyebrow={<span className="inline-flex items-center gap-1.5 text-live"><span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-live" />Updating live</span>}>
          <LiveMatches initial={(live.data ?? []) as unknown as MatchRow[]} scope={{ kind: "live" }} showTournament />
        </Section>
      )}

      {onNow.length > 1 && (
        <Section title="Happening now">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{onNow.slice(1).map((t) => <TournamentCard key={t.id} t={t} />)}</div>
        </Section>
      )}

      <Section title="Upcoming" action={<SectionLink href="/tournaments">All tournaments</SectionLink>}>
        {upcomingRows.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {upcomingRows.filter((t) => t.id !== featured?.id).map((t) => <TournamentCard key={t.id} t={t} />)}
            {upcomingRows.length === 1 && featured?.id === upcomingRows[0]!.id && (
              <p className="text-sm text-ink-2">The next event is featured above.</p>
            )}
          </div>
        ) : <Empty title="No events open for registration">New events appear here as soon as a host opens registration.</Empty>}
      </Section>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        <TopList title="Top men" rows={topMen} href="/leaderboard?d=MD" rated={rated} />
        <TopList title="Top women" rows={topWomen} href="/leaderboard?d=WD" rated={rated} />
      </div>

      {(recent.data?.length ?? 0) > 0 && (
        <Section title="Recent results" action={<SectionLink href="/tournaments?tab=past">All results</SectionLink>}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(recent.data as TournamentRow[]).map((t) => <TournamentCard key={t.id} t={t} />)}
          </div>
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

function TopList({ title, rows, href, rated }: { title: string; rows: TopRow[]; href: string; rated: boolean }) {
  return (
    <Section title={title}
      eyebrow={rated ? "PULSE rating" : "Most wins"}
      action={<SectionLink href={href}>Leaderboard</SectionLink>}>
      <Card className="divide-y divide-line">
        {rows.length ? rows.map((r, i) => (
          <Link key={r.id} href={`/players/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
            <span className={`score w-5 text-lg font-bold ${i < 3 ? "text-brand" : "text-ink-3"}`}>{i + 1}</span>
            <Avatar name={r.name} size={34} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{r.name}</span>
              <span className="block text-xs text-ink-3">{r.sub}</span>
            </span>
            <span className="score text-xl font-bold">{r.value}</span>
          </Link>
        )) : <p className="px-4 py-6 text-sm text-ink-2">{rated ? "No ratings yet." : "Results show here after the first event."}</p>}
      </Card>
    </Section>
  );
}

type Client = Awaited<ReturnType<typeof createClient>>;

async function topByRating(supabase: Client): Promise<[TopRow[], TopRow[]]> {
  // levels are rated separately: each list shows the highest level that has rated players of that gender
  const { data } = await supabase.from("current_ratings")
    .select("player_id, rating, sd, n_matches, entry_category, players!player_ratings_player_id_fkey(full_name, gender)")
    .order("rating", { ascending: false }).limit(1000);
  type R = { player_id: string; rating: number; n_matches: number; entry_category: string | null; players: { full_name: string; gender: "M" | "F" } };
  const rows = (data ?? []) as unknown as R[];
  const top = (g: "M" | "F") => {
    const mine = rows.filter((r) => r.players?.gender === g);
    const level = ["Advanced", "Intermediate", "Beginner"].find((l) => mine.some((r) => r.entry_category === l));
    return mine.filter((r) => r.entry_category === level).slice(0, 5)
      .map((r): TopRow => ({ id: r.player_id, name: r.players.full_name, value: fmtRating(r.rating), sub: `${level} · ${plural(r.n_matches, "match", "matches")}` }));
  };
  return [top("M"), top("F")];
}

async function topByResults(supabase: Client): Promise<[TopRow[], TopRow[]]> {
  const { data } = await supabase.rpc("player_results", { p_sport: "padel" });
  const table = resultTableFromTotals((data ?? []) as ResultTotals[]);
  const map = (r: ResultRow): TopRow => ({ id: r.id, name: r.name, value: String(r.won), sub: `${r.won}–${r.lost} · ${r.winPct}% won` });
  return [table.filter((r) => r.gender === "M").slice(0, 5).map(map), table.filter((r) => r.gender === "F").slice(0, 5).map(map)];
}

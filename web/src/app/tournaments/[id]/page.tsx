import { SupportedBy } from "@/app/host/t/[id]/brands";
import { scoringLabel } from "@/lib/scoring";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  type BracketNodeRow, type Court, type DrawData, type DrawEntryRow, type LiveCategory, type TeamNames, TournamentLive,
} from "@/components/tournament-live";
import { Avatar, BackLink, ButtonLink, Card, LevelBadge, LiveBadge, Notice, Pill } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { SportPill } from "@/components/tournament-card";
import { type PbSystem, systemLabel } from "@/lib/pickleball";
import {
  categoryLabel, DIVISION_LABEL, type Division, divisionAllows, fmtDate, fmtDateTime, genderOnly, fmtDateRange, fmtRating, type Level, LEVEL_ORDER, STATUS_LABEL,
} from "@/lib/format";
import { MATCH_SELECT, type MatchRow, type Scoring, sidePlayers } from "@/lib/queries";
import { RATINGS_PUBLIC } from "@/lib/flags";
import { createClient } from "@/lib/supabase/server";
import { ExtraBrackets } from "@/app/host/t/[id]/pb-formats";
import { LadderBoard, LeagueBoard, SocialBoard } from "@/components/pb-boards";
import { loadPbFormats, SOCIAL } from "@/lib/pb-data";

type Cat = { id: string; division: Division; level: Level; max_teams: number; entry_fee: number; format: string; scoring: Scoring; ladder_range: number };
export type EntryRow = {
  id: string;
  category_id: string;
  status: string;
  created_at: string;
  entry_players: { player_id: string; active: boolean; players: { id: string; full_name: string } }[];
};

const TABS = ["overview", "draw", "standings", "courts", "scorecard", "teams"] as const;

export async function generateMetadata({ params }: PageProps<"/tournaments/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("tournaments").select("name").eq("id", id).maybeSingle();
  return { title: data?.name ?? "Tournament" };
}

export default async function TournamentPage({ params, searchParams }: PageProps<"/tournaments/[id]">) {
  const [{ id }, sp, supabase, me] = await Promise.all([params, searchParams, createClient(), getWhoami()]);

<<<<<<< HEAD
  // everything for the page loads in one go (the tournament itself included)
  const [{ data: t }, { data: meRow }, cats, entries, matches, draws, courts, { data: sponsorRows }, { count: foodOpen }, announcements] = await Promise.all([
    supabase.from("tournaments")
      .select("id, name, venue, description, starts_on, ends_on, status, recognised, registration_closes_at, host_user, stream_url, cancel_reason, sport, pb_system")
      .eq("id", id).maybeSingle(),
    me.player_id
      ? supabase.from("players").select("gender").eq("id", me.player_id).maybeSingle()
      : Promise.resolve({ data: null as { gender: string | null } | null }),
=======
  const { data: t } = await supabase.from("tournaments")
    .select("id, name, venue, description, starts_on, ends_on, status, recognised, registration_closes_at, host_user, stream_url, cancel_reason, sport, pb_system")
    .eq("id", id).maybeSingle();
  if (!t) notFound();

  const [cats, entries, matches, draws, courts, { data: sponsorRows }, { count: foodOpen }, announcements] = await Promise.all([
>>>>>>> 3e3bfabeba71a4356a29e0989733a0f2128b2203
    supabase.from("tournament_categories").select("id, division, level, max_teams, entry_fee, format, scoring, ladder_range").eq("tournament_id", id),
    supabase.from("entries")
      .select("id, category_id, status, created_at, entry_players(player_id, active, players(id, full_name))")
      .eq("tournament_id", id).in("status", ["confirmed", "waitlisted", "solo_pool", "pending_partner"]).order("created_at"),
    supabase.from("matches").select(MATCH_SELECT).eq("tournament_id", id).limit(1000),
    supabase.from("draws")
      .select("id, category_id, format, qualifiers, seeding, status, draw_entries(entry_id, seed, pair_rating, provisional, group_label), bracket_nodes(id, round, idx, label, source_a, source_b, entry_a, entry_b, match_id, winner_entry)")
      .eq("tournament_id", id).eq("status", "published"),
    supabase.from("tournament_courts").select("name, stream_url, sort").eq("tournament_id", id).order("sort"),
    supabase.from("tournament_sponsors")
      .select("id, brand_name, tier, logo_url, website, tagline").eq("tournament_id", id).eq("status", "accepted").order("sort"),
    supabase.from("food_stalls").select("id", { count: "exact", head: true }).eq("tournament_id", id).eq("accepting", true),
    // only entrants and the host can read these (row-level security), so everyone else gets none
    supabase.from("tournament_announcements").select("id, title, body, created_at").eq("tournament_id", id).order("created_at", { ascending: false }).limit(10),
  ]);
  if (!t) notFound();

  const categories = ((cats.data ?? []) as Cat[]).sort((a, b) =>
    a.division.localeCompare(b.division) || LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level));
  const allEntries = (entries.data ?? []) as unknown as EntryRow[];
  const ids = [...new Set(allEntries.flatMap((e) => e.entry_players.map((p) => p.player_id)))];
  const { data: ratings } = ids.length
    ? await supabase.from("current_ratings").select("player_id, rating").in("player_id", ids)
    : { data: [] as { player_id: string; rating: number }[] };
  const rating = new Map((ratings ?? []).map((r) => [r.player_id, r.rating]));

  // entry id → names (active players), for draw sheets and court tiles
  const teamNames: TeamNames = {};
  for (const e of allEntries) teamNames[e.id] = e.entry_players.filter((p) => p.active).map((p) => p.players.full_name);
  const ms = (matches.data ?? []) as unknown as MatchRow[];
  for (const m of ms) {
    if (m.entry_a && !teamNames[m.entry_a]) teamNames[m.entry_a] = sidePlayers(m, "a").map((p) => p.full_name);
    if (m.entry_b && !teamNames[m.entry_b]) teamNames[m.entry_b] = sidePlayers(m, "b").map((p) => p.full_name);
  }
  const drawData: DrawData[] = (draws.data ?? []).map((d) => ({
    id: d.id, category_id: d.category_id, format: d.format as DrawData["format"], qualifiers: d.qualifiers,
    seeding: d.seeding as DrawData["seeding"], entries: (d.draw_entries ?? []) as DrawEntryRow[], nodes: (d.bracket_nodes ?? []) as BracketNodeRow[],
  }));

  const isPbEvent = t.sport !== "padel";   // pickleball and badminton share the game engine
  const individualCat = (c: Cat) => isPbEvent && (c.division === "MS" || c.division === "WS" || ["americano", "mexicano", "ladder"].includes(c.format));
  const compCats = isPbEvent ? categories.filter((c) => ["americano", "mexicano", "ladder", "league"].includes(c.format)) : [];
  const nameOf = new Map(Object.entries(teamNames).map(([k, v]) => [k, v.join(" & ")]));
  const pb = isPbEvent
    ? await loadPbFormats(supabase, compCats, drawData.map((d) => d.id), ms, nameOf, me.signed_in)
    : { byCat: {}, xb: {} } as Awaited<ReturnType<typeof loadPbFormats>>;
  const running = ["open", "closed", "live"].includes(t.status);
  const competition = compCats.length ? (
    <div className="space-y-8">
      {compCats.map((c) => {
        const x = pb.byCat[c.id] ?? {};
        return (
          <section key={c.id} className="space-y-3">
            <h2 className="text-lg font-bold">{categoryLabel(c.division, c.level)} <span className="text-sm font-normal text-ink-3">· {c.format === "league" ? "Team league" : c.format[0]!.toUpperCase() + c.format.slice(1)}</span></h2>
            {SOCIAL.includes(c.format) && <SocialBoard format={c.format} rows={x.social ?? []} matches={ms.filter((m) => m.category_id === c.id && m.stage === "americano" && m.status !== "voided")} />}
            {c.format === "ladder" && x.ladder && <LadderBoard categoryId={c.id} positions={x.ladder.positions} challenges={x.ladder.challenges} mine={x.ladder.mine} range={c.ladder_range} running={running} />}
            {c.format === "league" && x.league && <LeagueBoard squads={x.league.squads} ties={x.league.ties} table={x.league.table} />}
          </section>
        );
      })}
    </div>
  ) : undefined;
  const drawExtras = Object.fromEntries(Object.entries(pb.xb).map(([did, nodes]) => [did,
    <ExtraBrackets key={did} nodes={nodes} names={Object.fromEntries(nameOf)} matches={ms.filter((m) => m.draw_id === did)} />]));

  const mine = me.player_id
    ? allEntries.filter((e) => e.entry_players.some((p) => p.player_id === me.player_id && p.active))
    : [];
  const open = t.status === "open" && (!t.registration_closes_at || new Date(t.registration_closes_at) > new Date());
  const onlyFor = genderOnly(categories.map((c) => c.division));
  const myGender = (meRow?.gender ?? undefined) as "M" | "F" | undefined;
  // A player who can't enter any category here never sees a Register button.
  const shutOut = !!myGender && categories.length > 0 && !categories.some((c) => divisionAllows(c.division, myGender));
  const canRegister = open && !shutOut;
  const requested = typeof sp.tab === "string" && (TABS as readonly string[]).includes(sp.tab) ? sp.tab : null;
  const initialTab = (requested ?? (t.status === "live" ? "courts" : drawData.length ? "draw" : competition ? "standings" : "overview")) as (typeof TABS)[number];

  const overview = (
    <div className="space-y-6">
      {t.description && <p className="max-w-2xl whitespace-pre-line text-[15px] text-ink-2">{t.description}</p>}
      {mine.length > 0 && (
        <Notice tone="brand" title="You're entered">
          {mine.map((e) => {
            const c = categories.find((x) => x.id === e.category_id);
            const mate = e.entry_players.find((p) => p.player_id !== me.player_id && p.active);
            const solo = c ? individualCat(c) : false;
            return (
              <p key={e.id}>
                {c && categoryLabel(c.division, c.level)}:{" "}
                {e.status === "confirmed" ? (solo ? "you're in" : `with ${mate?.players.full_name}`) :
                  e.status === "waitlisted" ? (solo ? "on the waiting list" : `on the waiting list with ${mate?.players.full_name}`) :
                  e.status === "solo_pool" ? "in the random-teammate pool" : "waiting for your partner to accept"}
              </p>
            );
          })}
          <Link href="/me#registrations" className="mt-1 inline-block font-semibold underline">Manage my registrations</Link>
        </Notice>
      )}
      {open && shutOut && (
        <Notice tone="warn" title={onlyFor === "Women only" ? "This tournament is for women only" : onlyFor === "Men only" ? "This tournament is for men only" : "No category here is open to you"}>
          <p>None of its categories accept {myGender === "M" ? "men" : "women"}, so you can&apos;t register for it.</p>
          <Link href="/tournaments" className="mt-1 inline-block font-semibold underline">Find another tournament</Link>
        </Notice>
      )}
      {canRegister && (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold">Registration is open</p>
            <p className="text-sm text-ink-2">Pick a category, then a partner or a random teammate.</p>
          </div>
          <ButtonLink href={me.signed_in ? `/tournaments/${t.id}/register` : `/login?next=/tournaments/${t.id}/register`}>
            {me.signed_in ? "Register" : "Sign in to register"}
          </ButtonLink>
        </Card>
      )}
      <Card className="divide-y divide-line">
        {categories.map((c) => {
          const n = allEntries.filter((e) => e.category_id === c.id && e.status === "confirmed").length;
          const wl = allEntries.filter((e) => e.category_id === c.id && e.status === "waitlisted").length;
          return (
            <div key={c.id} className="flex items-center gap-4 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">{DIVISION_LABEL[c.division]} <LevelBadge level={c.level} /></p>
                <p className="mt-0.5 text-[13px] text-ink-2">
                  {c.format === "league" && isPbEvent ? "Team league · squads picked by the organiser · " : ""}{scoringLabel(c.scoring)}{c.entry_fee ? ` · ₹${c.entry_fee}` : ""}{wl ? ` · ${wl} waiting` : ""}
                </p>
              </div>
              {!(c.format === "league" && isPbEvent) && (
                <div className="w-28 shrink-0 text-right">
                  <p className="text-sm font-semibold tabular">{n}<span className="font-normal text-ink-3">/{c.max_teams} {individualCat(c) ? "players" : "teams"}</span></p>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line" aria-hidden>
                    <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.round((n / Math.max(1, c.max_teams)) * 100))}%` }} />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </Card>
    </div>
  );

  const teamsPanel = (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {categories.map((c) => {
        const teams = allEntries.filter((e) => e.category_id === c.id && e.status === "confirmed");
        const waiting = allEntries.filter((e) => e.category_id === c.id && e.status === "waitlisted");
        const solo = allEntries.filter((e) => e.category_id === c.id && e.status === "solo_pool");
        const line = (e: EntryRow) => {
          const ps = e.entry_players.filter((p) => p.active);
          return (
            <li key={e.id} className="flex items-center gap-2 text-sm">
              <div className="flex -space-x-2">{ps.map((p) => <Avatar key={p.player_id} name={p.players.full_name} size={26} />)}</div>
              <span className="min-w-0 truncate">
                {ps.map((p, i) => (
                  <span key={p.player_id}>
                    {i > 0 && <span className="text-ink-3"> & </span>}
                    <Link href={`/players/${p.player_id}`} className="font-medium hover:underline">{p.players.full_name}</Link>
                    {RATINGS_PUBLIC && t.sport === "padel" && <span className="text-ink-3 tabular"> {fmtRating(rating.get(p.player_id) ?? null)}</span>}
                  </span>
                ))}
              </span>
            </li>
          );
        };
        return (
          <Card key={c.id} className="space-y-3 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold">{DIVISION_LABEL[c.division]} <LevelBadge level={c.level} className="ml-1" /></p>
              <span className="text-sm text-ink-2 tabular">{teams.length}/{c.max_teams} {individualCat(c) ? "players" : "teams"}</span>
            </div>
            {teams.length > 0 ? <ul className="space-y-2">{teams.map(line)}</ul> : <p className="text-sm text-ink-3">No teams yet.</p>}
            {waiting.length > 0 && (
              <div className="space-y-2 border-t border-line pt-3">
                <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Waiting list</p>
                <ol className="space-y-2">{waiting.map(line)}</ol>
              </div>
            )}
            {solo.length > 0 && <p className="text-xs text-ink-3">{solo.length} waiting for a random teammate</p>}
          </Card>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <BackLink href="/tournaments">Tournaments</BackLink>
<<<<<<< HEAD
        {/* phones: title, then a row of numbers; desktop: numbers and actions sit at the right */}
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 space-y-2 md:flex-1">
=======
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1 space-y-2">
>>>>>>> 3e3bfabeba71a4356a29e0989733a0f2128b2203
            <div className="flex flex-wrap gap-2">
              {t.status === "live" ? <LiveBadge /> :
                <Pill tone={t.status === "open" ? "brand" : t.status === "cancelled" ? "danger" : "neutral"}>{STATUS_LABEL[t.status]}</Pill>}
              {t.sport !== "padel" && <SportPill sport={t.sport} />}
              {onlyFor && <Pill>{onlyFor}</Pill>}
              {t.sport === "pickleball" && <Pill>{systemLabel(t.pb_system as PbSystem)}</Pill>}
              {RATINGS_PUBLIC && (t.recognised ? <Pill tone="brand">Counts toward ratings</Pill>
                : t.status === "submitted" ? <Pill tone="warn">Awaiting rating review</Pill> : null)}
              {open && t.registration_closes_at && <Pill>Closes {fmtDate(t.registration_closes_at)}</Pill>}
            </div>
            <h1 className="text-[28px] font-bold leading-tight tracking-tight md:text-[38px]">{t.name}</h1>
            <p className="text-[15px] text-ink-2">{fmtDateRange(t.starts_on, t.ends_on)} · {t.venue || "Hyderabad"}</p>
          </div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="flex gap-6">
            <div><div className="score text-3xl font-bold leading-none">{allEntries.filter((e) => e.status === "confirmed").length}</div><div className="text-xs text-ink-2">teams</div></div>
            <div><div className="score text-3xl font-bold leading-none">{categories.length}</div><div className="text-xs text-ink-2">{categories.length === 1 ? "category" : "categories"}</div></div>
            <div><div className="score text-3xl font-bold leading-none">{ms.filter((m) => m.status === "final").length}</div><div className="text-xs text-ink-2">played</div></div>
          </div>
          {!!foodOpen && t.status !== "submitted" && t.status !== "cancelled" && (
            <ButtonLink variant={open ? "secondary" : "primary"} href={`/tournaments/${t.id}/food`}>Order food</ButtonLink>
          )}
          {/* on phones the "Registration is open" card below carries this button */}
          {canRegister && (
            <span className="hidden md:inline-flex">
              <ButtonLink href={me.signed_in ? `/tournaments/${t.id}/register` : `/login?next=/tournaments/${t.id}/register`}>
                {me.signed_in ? "Register" : "Sign in to register"}
              </ButtonLink>
            </span>
          )}
          </div>
        </div>
      </header>

      <SupportedBy sponsors={(sponsorRows ?? []) as unknown as Parameters<typeof SupportedBy>[0]["sponsors"]} />

      {t.status === "cancelled" && (
        <Notice tone="danger" title="This tournament was cancelled">{t.cancel_reason}</Notice>
      )}

      {(announcements.data ?? []).length > 0 && (
        <section id="announcements" className="scroll-mt-24 space-y-2">
          <h2 className="text-lg font-bold tracking-tight">From the host</h2>
          <div className="space-y-2">
            {(announcements.data ?? []).map((a, i) => (
              <Card key={a.id} className={`space-y-1 p-4 ${i === 0 ? "border-brand/40 bg-brand-soft/40" : ""}`}>
                <p className="font-semibold">{a.title}</p>
                <p className="whitespace-pre-line text-sm text-ink-2">{a.body}</p>
                <p className="text-xs text-ink-3">{fmtDateTime(a.created_at)}</p>
              </Card>
            ))}
          </div>
        </section>
      )}

      <TournamentLive
        tournamentId={t.id}
        status={t.status}
        streamUrl={t.stream_url}
        initialTab={initialTab}
        initialMatches={ms}
        categories={categories.map((c) => ({ id: c.id, division: c.division, level: c.level, scoring: c.scoring })) as LiveCategory[]}
        draws={drawData}
        teams={teamNames}
        courts={((courts.data ?? []) as Court[]).map((c) => ({ name: c.name, stream_url: c.stream_url }))}
        event={{ name: t.name, dates: fmtDateRange(t.starts_on, t.ends_on), venue: t.venue ?? "" }}
        overview={overview}
        teamsPanel={teamsPanel}
        competition={competition}
        drawExtras={drawExtras}
      />
    </div>
  );
}

import Link from "next/link";
import { TestToggle } from "./test-toggle";
import { notFound } from "next/navigation";
import { NotAllowed } from "@/components/not-allowed";
import { BackLink, ButtonLink, Card, cx, LevelBadge, LiveBadge, Notice, Pill, Section, Stat } from "@/components/ui";
import { getUserId, getWhoami } from "@/lib/auth";
import {
  categoryLabel, DIVISION_LABEL, type Division, fmtDateRange, fmtDateTime, fmtRating, fmtTime, type Level, LEVEL_ORDER, STATUS_LABEL,
} from "@/lib/format";
import { MATCH_SELECT, type MatchRow, type Scoring, sideName } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { AddCategory, CategoryControls, DeleteMatch, DetailsEditor, EntryWithdraw, MatchCreator, PairPool, StatusControls } from "./controls";
import { SportPill } from "@/components/tournament-card";
import { type PbSystem, pbRules, systemLabel } from "@/lib/pickleball";
import { AnnounceForm } from "./announce";
import { Brands, type Sponsor } from "./brands";
import { FoodPartners, type HostInvite, type HostStall } from "./food";
import { AddSingle, ExtraBrackets, LadderAdmin, LeagueAdmin, SocialAdmin } from "./pb-formats";
import { loadPbFormats, NO_DRAW, SOCIAL } from "@/lib/pb-data";
import { type DrawData, DrawSheet, type TeamNames } from "@/components/tournament-live";
import {
  AddTeam, ArrangeDraw, CourtsEditor, DiscardDraw, EventTools, GenerateDraw, MatchDay, MatchResultMenu, PublishDraw, ReplacePlayer,
  CourtPicker, FormatSettings, KnockoutEditor, ScorersEditor, ScoringSelect, ShiftSchedule, SwapPublishedTeams, TimePicker, UnpublishDraw,
} from "./tools";

export const metadata = { title: "Manage tournament" };

export type HostEntry = {
  id: string; category_id: string; status: string; created_at: string;
  entry_players: { player_id: string; active: boolean; players: { id: string; full_name: string } }[];
};

const PB_FORMAT_LABEL: Record<string, string> = {
  knockout: "Knockout", round_robin: "Round robin", knockout_plate: "Knockout + plate", double_elim: "Double elimination",
  americano: "Americano", mexicano: "Mexicano", ladder: "Ladder", league: "Team league",
};

const TABS = [
  ["overview", "Overview", "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
  ["entrants", "Teams", "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.8-3.5 3.5-5.5 6.5-5.5s5.7 2 6.5 5.5M17 11a2.5 2.5 0 1 0 0-5M17.5 14.5c2.2.3 3.6 1.9 4 4"],
  ["announce", "Announce", "M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"],
  ["draw", "Draw", "M4 5h5v5H4zM4 14h5v5H4zM9 7.5h4v9H9M13 12h7"],
  ["matchday", "Match day", "M3 5h18v14H3zM12 5v14M3 12h18"],
  ["formats", "Match formats", "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4"],
  ["staff", "Courts & scorers", "M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"],
  ["food", "Food & drinks", "M5 3v8a3 3 0 0 0 3 3v7M8 3v6M11 3v8a3 3 0 0 1-3 3M17 21V3c-2 1.5-3 4-3 7v4h3"],
  ["brands", "Sponsors", "M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01"],
  ["matches", "All matches", "M4 6h16M4 12h16M4 18h16"],
  ["settings", "Event settings", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"],
] as const;

/** The five stages every event goes through, and where this one is. */
const STEPS = ["Setup", "Registration", "Draw", "Match day", "Results"] as const;
function stepIndex(status: string, publishedDraws: number) {
  switch (status) {
    case "draft": return 0;
    case "open": return 1;
    case "closed": return publishedDraws ? 3 : 2;
    case "live": return 3;
    case "completed": return 4;
    case "submitted": return 5;
    default: return 0;
  }
}

/** Level colour for a category (Mixed gets its own). */
function catTone(division: Division, level: Level) {
  if (division === "XD") return "bg-lv-mix";
  return level === "pro" ? "bg-lv-pro" : level === "medium" ? "bg-lv-med" : "bg-lv-beg";
}
type Tab = (typeof TABS)[number][0];

export default async function ManageTournament({ params, searchParams }: PageProps<"/host/t/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getWhoami();
  if (!me.is_host) return <NotAllowed role="host" signedIn={me.signed_in} />;
  const supabase = await createClient();
  const { data: t } = await supabase.from("tournaments")
    .select("id, name, venue, description, starts_on, ends_on, status, recognised, registration_closes_at, host_user, stream_url, cancel_reason, sport, pb_system, is_test")
    .eq("id", id).maybeSingle();
  if (!t) notFound();
  const userId = await getUserId();
  if (t.host_user !== userId && !me.is_admin) return <NotAllowed role="host" signedIn />;
  const tab: Tab = (TABS.find(([k]) => k === sp.tab)?.[0]) ?? (t.status === "live" ? "matchday" : "overview");

  const [cats, entries, matches, draws, courts, scorers] = await Promise.all([
    supabase.from("tournament_categories").select("id, division, level, max_teams, entry_fee, format, scoring, knockout_scoring, semi_scoring, final_scoring, ladder_range, ladder_days, league_rubbers, league_decider_rules, league_decider_system, league_decider_team").eq("tournament_id", id),
    supabase.from("entries").select("id, category_id, status, created_at, entry_players(player_id, active, players(id, full_name))")
      .eq("tournament_id", id).in("status", ["confirmed", "waitlisted", "solo_pool", "pending_partner"]).order("created_at"),
    supabase.from("matches").select(MATCH_SELECT).eq("tournament_id", id).order("scheduled_at", { nullsFirst: false }).limit(1000),
    supabase.from("draws").select("id, category_id, format, qualifiers, seeding, status, health, draw_entries(entry_id, seed, pair_rating, provisional, group_label), bracket_nodes(id, round, idx, label, source_a, source_b, entry_a, entry_b, match_id, winner_entry)")
      .eq("tournament_id", id),
    supabase.from("tournament_courts").select("name, stream_url, sort").eq("tournament_id", id).order("sort"),
    supabase.from("tournament_scorers").select("email, match_ids, courts").eq("tournament_id", id),
  ]);
  // food tab: invites, stalls and their order totals (only loaded on that tab)
  const [inviteRes, stallRes, orderRes, hostRes] = tab === "food" ? await Promise.all([
    supabase.from("food_invites").select("*").eq("tournament_id", id).order("created_at", { ascending: false }),
    supabase.from("food_stalls").select("id, name, partner_id, accepting, paused_by_host, removed_at, food_items(count)").eq("tournament_id", id).order("sort"),
    supabase.from("food_orders").select("stall_id, status, total").eq("tournament_id", id).neq("status", "cancelled").limit(5000),
    supabase.from("players").select("full_name").eq("user_id", t.host_user ?? "").maybeSingle(),
  ]) : tab === "brands" ? [{ data: [] }, { data: [] }, { data: [] },
    await supabase.from("players").select("full_name").eq("user_id", t.host_user ?? "").maybeSingle()]
    : [{ data: [] }, { data: [] }, { data: [] }, { data: null }];
  const sponsors = tab === "brands" ? (((await supabase.rpc("host_sponsors", { p_tournament: id })).data ?? []) as unknown as Sponsor[]) : [];
  const foodOrders = (orderRes.data ?? []) as { stall_id: string; status: string; total: number }[];
  type StallRow = Omit<HostStall, "orders" | "open" | "sales" | "items"> & { food_items?: { count: number }[] };
  const foodStalls: HostStall[] = ((stallRes.data ?? []) as unknown as StallRow[]).map(({ food_items, ...st }) => {
    const os = foodOrders.filter((o) => o.stall_id === st.id);
    return { ...st, orders: os.length, open: os.filter((o) => o.status !== "done").length,
             sales: os.reduce((a, o) => a + o.total, 0), items: food_items?.[0]?.count ?? 0 };
  });
  const foodInvites = (inviteRes.data ?? []) as unknown as HostInvite[];
  const hostName = (hostRes.data as { full_name?: string } | null)?.full_name ?? "The organiser";
  type Cat = { id: string; division: Division; level: Level; max_teams: number; entry_fee: number; format: string; scoring: Scoring; knockout_scoring: Scoring | null; semi_scoring: Scoring | null; final_scoring: Scoring | null;
    ladder_range: number; ladder_days: number; league_rubbers: string[];
    league_decider_rules: string | null; league_decider_system: string | null; league_decider_team: boolean };
  const categories = ((cats.data ?? []) as unknown as Cat[])
    .sort((a, b) => a.division.localeCompare(b.division) || LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level));
  const all = (entries.data ?? []) as unknown as HostEntry[];
  const ids = [...new Set(all.flatMap((e) => e.entry_players.map((p) => p.player_id)))];
  const [contacts, ratings] = ids.length ? await Promise.all([
    supabase.from("player_contacts").select("player_id, phone, email").in("player_id", ids),
    supabase.from("current_ratings").select("player_id, rating").in("player_id", ids),
  ]) : [{ data: [] }, { data: [] }];
  const contact = new Map((contacts.data ?? []).map((c) => [c.player_id, c]));
  const rating = new Map((ratings.data ?? []).map((r) => [r.player_id, r.rating]));
  const ms = (matches.data ?? []) as unknown as MatchRow[];
  const locked = t.status === "submitted" || t.status === "cancelled";
  const teamName = (e: HostEntry) => e.entry_players.filter((p) => p.active).map((p) => p.players.full_name).join(" & ");
  const nameOf = new Map(all.map((e) => [e.id, teamName(e)]));
  const courtNames = (courts.data ?? []).map((c) => c.name);
  type DrawRow = {
    id: string; category_id: string; format: DrawData["format"]; qualifiers: number; seeding: DrawData["seeding"]; status: string;
    health: { matches?: number; mean_competitiveness?: number; lopsided?: number; provisional_matches?: number; worst?: { a: string; b: string; group: string; share: number }[] };
    draw_entries: DrawData["entries"];
    bracket_nodes: DrawData["nodes"];
  };
  const drawList = (draws.data ?? []) as unknown as DrawRow[];
  const teamNames: TeamNames = Object.fromEntries(all.map((e) => [e.id, e.entry_players.filter((p) => p.active).map((p) => p.players.full_name)]));
  const event = { name: t.name, dates: fmtDateRange(t.starts_on, t.ends_on), venue: t.venue ?? "" };
  const isPbEvent = t.sport !== "padel";   // pickleball and badminton share the game engine
  const individualCat = (c: Cat) => isPbEvent && (c.division === "MS" || c.division === "WS" || ["americano", "mexicano", "ladder"].includes(c.format));
  const pb = isPbEvent && (tab === "draw" || tab === "overview")
    ? await loadPbFormats(supabase, categories, drawList.map((d) => d.id), ms, nameOf)
    : { byCat: {}, xb: {} } as Awaited<ReturnType<typeof loadPbFormats>>;

  // ── at-a-glance numbers for the overview ──
  const playable = ms.filter((m) => m.status !== "voided");
  const played = playable.filter((m) => m.status === "final").length;
  const liveNow = playable.filter((m) => m.status === "live");
  const confirmedTeams = all.filter((e) => e.status === "confirmed").length;
  // everyone the announcement will reach: players on a live entry
  const announceTo = new Set(all.filter((e) => ["confirmed", "waitlisted", "solo_pool", "pending_partner"].includes(e.status))
    .flatMap((e) => e.entry_players.filter((p) => p.active).map((p) => p.player_id))).size;
  const sentAnnouncements = tab === "announce"
    ? await supabase.from("tournament_announcements").select("id, title, body, recipients, created_at, include_new").eq("tournament_id", id).order("created_at", { ascending: false }).limit(20)
    : { data: [] as { id: string; title: string; body: string; recipients: number; created_at: string; include_new: boolean }[] };
  const published = drawList.filter((d) => d.status === "published").length;
  const step = stepIndex(t.status, published);
  const now = Date.now();
  const late = playable.filter((m) => m.status === "scheduled" && m.scheduled_at && new Date(m.scheduled_at).getTime() < now - 15 * 60_000);
  const clashCourts = [...new Set(liveNow.map((m) => m.court).filter((c) => c && liveNow.filter((x) => x.court === c).length > 1))];
  const waitlisted = all.filter((e) => e.status === "waitlisted").length;
  const soloPool = all.filter((e) => e.status === "solo_pool").length;
  const noDraw = categories.filter((c) => !(isPbEvent && ["americano", "mexicano", "ladder", "league"].includes(c.format))
    && !drawList.some((d) => d.category_id === c.id && d.status === "published"));
  const tabHref = (k: string) => `/host/t/${t.id}?tab=${k}`;
  const alerts: { title: string; body: string; href: string; cta: string; tone: "live" | "warn" | "info" }[] = [];
  for (const c of clashCourts) alerts.push({ title: `${c} has two live matches`, body: "Two matches were started on the same court. Move one to a free court so live scores stay correct.", href: tabHref("matchday"), cta: "Fix on match day", tone: "live" });
  if (late.length) alerts.push({ title: `${late.length} match${late.length === 1 ? " is" : "es are"} running late`, body: "They were due to start more than 15 minutes ago. Shift the schedule so players and viewers see real times.", href: tabHref("matchday"), cta: "Shift schedule", tone: "warn" });
  if ((t.status === "closed" || t.status === "live") && noDraw.length) alerts.push({ title: `${noDraw.length} categor${noDraw.length === 1 ? "y has" : "ies have"} no published draw`, body: noDraw.map((c) => categoryLabel(c.division, c.level)).join(", "), href: tabHref("draw"), cta: "Open draws", tone: "warn" });
  if (soloPool) alerts.push({ title: `${soloPool} player${soloPool === 1 ? "" : "s"} waiting for a random partner`, body: "Pair them up from the Teams tab before you make the draw.", href: tabHref("entrants"), cta: "Pair players", tone: "info" });
  if (waitlisted) alerts.push({ title: `${waitlisted} team${waitlisted === 1 ? "" : "s"} on a waiting list`, body: "They move up automatically when a team withdraws.", href: tabHref("entrants"), cta: "See teams", tone: "info" });
  const next = (() => {
    switch (t.status) {
      case "draft": return { title: "Finish setting up, then open registration", body: "Check categories, courts and dates. Opening registration makes the event public.", href: tabHref("entrants"), cta: "Review categories" };
      case "open": return { title: `Registration is open · ${confirmedTeams} teams in`, body: "Add walk-in teams on the Teams tab. Close registration when you're ready to make the draws.", href: tabHref("entrants"), cta: "Manage teams" };
      case "closed": return published ? { title: "Draws are published · start the event when play begins", body: "Starting the event lets scorers score and puts live scores on the public page.", href: tabHref("draw"), cta: "Check draws" } : { title: "Make the draws", body: "Generate a draw for each category, check it, then publish to schedule every match.", href: tabHref("draw"), cta: "Open draws" };
      case "live": return { title: `${playable.length - played} match${playable.length - played === 1 ? "" : "es"} left to play`, body: liveNow.length ? `${liveNow.length} court${liveNow.length === 1 ? " is" : "s are"} live right now.` : "No court is live right now.", href: tabHref("matchday"), cta: "Go to match day" };
      case "completed": return { title: "Submit the results", body: "Check scores in All matches, then submit. An admin then decides whether they count toward ratings.", href: tabHref("matches"), cta: "Check scores" };
      case "submitted": return { title: t.recognised ? "Results count toward ratings" : "Waiting for admin review", body: t.recognised ? "Players' ratings now include this event." : "An admin checks the results before they count toward ratings.", href: `/tournaments/${t.id}`, cta: "View public page" };
      default: return { title: "This event was cancelled", body: t.cancel_reason ?? "", href: `/tournaments/${t.id}`, cta: "View public page" };
    }
  })();
  const allCourts = [...new Set([...courtNames, ...ms.map((x) => x.court).filter(Boolean)])];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <BackLink href="/host">Tournaments</BackLink>
          <h1 className="text-[28px] font-bold leading-tight tracking-tight md:text-[34px]">{t.name}</h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-ink-2">
            {t.status === "live" ? <LiveBadge /> : <Pill tone={t.status === "cancelled" ? "danger" : "neutral"}>{STATUS_LABEL[t.status]}</Pill>}
            {t.sport !== "padel" && <SportPill sport={t.sport} />}
            {t.sport === "pickleball" && <Pill>{systemLabel(t.pb_system as PbSystem)}</Pill>}
            {t.is_test && <Pill tone="warn">Test event · hidden from public</Pill>}
            {t.recognised && <Pill tone="brand">Counts toward ratings</Pill>}
            <span>{fmtDateRange(t.starts_on, t.ends_on)} · {t.venue || "Hyderabad"} · {categories.length} categor{categories.length === 1 ? "y" : "ies"}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <TestToggle tournamentId={t.id} isTest={!!t.is_test} />
          <ButtonLink href={`/tournaments/${t.id}`} variant="secondary">Public page</ButtonLink>
          {t.status === "live" && <ButtonLink href={tabHref("matchday")}>Open match day</ButtonLink>}
        </div>
      </header>

      <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
        <nav aria-label="Manage" className="-mx-4 mb-5 overflow-x-auto px-4 lg:sticky lg:top-24 lg:mx-0 lg:mb-0 lg:self-start lg:overflow-visible lg:px-0">
          <ul className="flex w-max gap-1.5 lg:w-auto lg:flex-col lg:gap-0.5">
            {TABS.map(([k, label, icon]) => (
              <li key={k}>
                <Link href={tabHref(k)} aria-current={tab === k ? "page" : undefined}
                  className={cx("flex min-h-11 items-center gap-3 whitespace-nowrap rounded-full border px-4 text-sm font-semibold lg:rounded-[10px] lg:border-0 lg:px-3 lg:text-[15px] lg:font-medium",
                    tab === k ? "border-ink bg-ink text-bg lg:bg-surface-2 lg:text-ink" : "border-line text-ink-2 hover:text-ink lg:hover:bg-surface-2")}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="hidden shrink-0 lg:block"><path d={icon} /></svg>
                  {label}
                  {k === "matchday" && liveNow.length > 0 && <span className="live-dot h-2 w-2 rounded-full bg-live lg:ml-auto" aria-label={`${liveNow.length} live`} />}
                  {k === "entrants" && <span className="score text-[15px] text-ink-3 lg:ml-auto">{confirmedTeams}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-6">
      {tab === "overview" && (
        <div className="space-y-6">
          <ol aria-label="Event progress" className="grid grid-cols-5 gap-2">
            {STEPS.map((label, i) => (
              <li key={label} className="space-y-2">
                <span className={cx("block h-1 rounded-full", i < step ? "bg-brand" : i === step ? (t.status === "live" ? "bg-live" : "bg-ink") : "bg-line")} />
                <span className={cx("block text-[12px] font-semibold md:text-[13px]", i <= step ? "text-ink" : "text-ink-3")}>
                  <span className="score mr-1 text-[14px]">{i + 1}</span>{label}
                </span>
              </li>
            ))}
          </ol>

          <Card className="flex flex-wrap items-center gap-5 p-5 md:p-6">
            <div className="min-w-0 flex-[1_1_320px] space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-brand">Next step</p>
              <p className="text-xl font-bold md:text-[22px]">{next.title}</p>
              {next.body && <p className="text-[15px] text-ink-2">{next.body}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusControls tournamentId={t.id} status={t.status} />
              <ButtonLink href={next.href} variant="secondary">{next.cta}</ButtonLink>
            </div>
          </Card>
          {t.status === "cancelled" && <Notice tone="danger">Cancelled: {t.cancel_reason}</Notice>}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Matches played" value={played} of={`/ ${playable.length}`} note={playable.length ? `${playable.length - played} to go` : "No matches yet"} />
            <Stat label="Live now" value={liveNow.length} of={`/ ${Math.max(courtNames.length, 1)} courts`} tone={liveNow.length ? "live" : undefined}
              note={clashCourts.length ? `Clash on ${clashCourts.join(", ")}` : `${Math.max(courtNames.length - liveNow.length, 0)} court${courtNames.length - liveNow.length === 1 ? "" : "s"} free`} />
            <Stat label="Teams" value={confirmedTeams} note={`${categories.length} categor${categories.length === 1 ? "y" : "ies"}`} />
            <Stat label="Running late" value={late.length} of="matches" tone={late.length ? "warn" : undefined} note={late.length ? "Shift the schedule" : "On schedule"} />
          </div>

          <div className="space-y-6">
            {alerts.length > 0 ? (
              <section aria-labelledby="attention" className="space-y-3">
                <h2 id="attention" className="flex items-center gap-2 text-[17px] font-bold">
                  Needs attention
                  <span className="score rounded-full bg-live px-2 text-[15px] text-bg">{alerts.length}</span>
                </h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {alerts.map((a) => (
                    <div key={a.title} className="flex gap-3 rounded-xl border border-line bg-surface p-4">
                      <span aria-hidden className={cx("w-1 shrink-0 rounded-full", a.tone === "live" ? "bg-live" : a.tone === "warn" ? "bg-warn" : "bg-lv-med")} />
                      <div className="min-w-0 space-y-1.5">
                        <p className="font-semibold">{a.title}</p>
                        {a.body && <p className="text-[13px] text-ink-2">{a.body}</p>}
                        <Link href={a.href} className="text-sm font-semibold text-brand">{a.cta} →</Link>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink-2"><span aria-hidden className="h-2 w-2 rounded-full bg-brand" />All clear. Nothing needs you right now.</p>
            )}
            <Card className="min-w-0 overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-4">
                <h2 className="text-[17px] font-bold">Categories</h2>
                <Link href={tabHref("formats")} className="text-sm font-semibold text-brand">Edit formats</Link>
              </div>
              <div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[12px] uppercase tracking-[0.06em] text-ink-3">
                      <th scope="col" className="px-5 py-3 font-semibold">Category</th>
                      <th scope="col" className="px-2 py-3 font-semibold">Teams</th>
                      <th scope="col" className="px-2 py-3 font-semibold">Stage</th>
                      <th scope="col" className="hidden w-[30%] px-2 py-3 font-semibold sm:table-cell">Played</th>
                      <th scope="col" className="px-4 py-3"><span className="sr-only">Open</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((c) => {
                      const cm = playable.filter((m) => m.category_id === c.id);
                      const done = cm.filter((m) => m.status === "final").length;
                      const d = drawList.find((x) => x.category_id === c.id);
                      const teamsIn = all.filter((e) => e.category_id === c.id && e.status === "confirmed").length;
                      const ko = cm.filter((m) => m.stage === "knockout" && m.status !== "final");
                      const stage = isPbEvent && NO_DRAW.includes(c.format) ? (cm.length ? (cm.some((m) => m.status !== "final") ? "In play" : "Up to date") : "Not started")
                        : !d ? "No draw yet" : d.status === "draft" ? "Draft draw"
                        : cm.length && done === cm.length ? "Finished"
                        : cm.some((m) => m.stage === "group" && m.status !== "final") ? "Groups"
                        : ko[0]?.round_label || "Knockout";
                      const pct = cm.length ? Math.round((done / cm.length) * 100) : 0;
                      return (
                        <tr key={c.id} className="border-t border-line">
                          <td className="px-5 py-4">
                            <span className="flex items-center gap-2.5 font-semibold"><span className={cx("h-2.5 w-2.5 rounded-[3px]", catTone(c.division, c.level))} aria-hidden />{categoryLabel(c.division, c.level)}</span>
                          </td>
                          <td className="score px-2 py-4 text-lg font-semibold">{teamsIn}<span className="text-sm text-ink-3">/{c.max_teams}</span></td>
                          <td className="px-2 py-4"><span className="rounded-full bg-surface-2 px-2.5 py-1 text-[13px] whitespace-nowrap">{stage}</span></td>
                          <td className="hidden px-2 py-4 sm:table-cell">
                            <span className="flex items-center gap-3">
                              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"><span className={cx("block h-full", catTone(c.division, c.level))} style={{ width: `${pct}%` }} /></span>
                              <span className="score min-w-12 text-[15px] text-ink-2">{done}/{cm.length}</span>
                            </span>
                          </td>
                          <td className="px-4 py-4 text-right"><Link href={tabHref("draw")} className="whitespace-nowrap font-semibold text-brand">Open →</Link></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "announce" && (
        <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
          <AnnounceForm tournamentId={t.id} entrants={announceTo} />
          <Card className="space-y-3 p-5">
            <h2 className="text-[17px] font-bold">Sent so far</h2>
            {(sentAnnouncements.data ?? []).length === 0 ? <p className="text-sm text-ink-2">Nothing yet. Your announcements will be listed here.</p> : (
              <ul className="space-y-3">
                {(sentAnnouncements.data ?? []).map((a) => (
                  <li key={a.id} className="rounded-xl border border-line p-3">
                    <p className="font-semibold">{a.title}</p>
                    <p className="mt-0.5 whitespace-pre-line text-sm text-ink-2">{a.body}</p>
                    <p className="mt-1.5 text-xs text-ink-3">{fmtDateTime(a.created_at)} · sent to {a.recipients} {a.recipients === 1 ? "player" : "players"}{a.include_new ? " · new players get it too" : ""}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "staff" && (
        <div className="space-y-4">
          <CourtsEditor tournamentId={t.id} courts={courts.data ?? []} streamUrl={t.stream_url} />
          {!locked && (
            <ScorersEditor tournamentId={t.id}
              scorers={(scorers.data ?? []).map((s) => ({ email: s.email as string, match_ids: (s.match_ids ?? []) as string[], courts: (s.courts ?? []) as string[] }))}
              courts={allCourts}
              matches={ms.filter((m) => m.status === "scheduled" || m.status === "live").map((m) => ({
                id: m.id,
                label: [m.court, m.scheduled_at && fmtTime(m.scheduled_at), m.round_label,
                  `${sideName(m, "a", (n) => n.split(" ")[0]!)} v ${sideName(m, "b", (n) => n.split(" ")[0]!)}`]
                  .filter(Boolean).join(" · "),
              }))} />
          )}
        </div>
      )}

      {tab === "settings" && (
        <div className="grid gap-4 lg:grid-cols-2">
          {!locked ? <Card className="space-y-2 p-5"><h2 className="text-[17px] font-bold">Event details</h2><p className="text-sm text-ink-2">{t.name} · {fmtDateRange(t.starts_on, t.ends_on)} · {t.venue || "Hyderabad"}</p><DetailsEditor t={t} /></Card>
            : <Notice>Results are locked, so event details can't change.</Notice>}
          <EventTools t={t} />
        </div>
      )}

      {tab === "entrants" && (
        <div className="space-y-4">
          {categories.map((c) => {
            const teams = all.filter((e) => e.category_id === c.id && e.status === "confirmed");
            const waiting = all.filter((e) => e.category_id === c.id && e.status === "waitlisted");
            const pending = all.filter((e) => e.category_id === c.id && e.status === "pending_partner");
            const solo = all.filter((e) => e.category_id === c.id && e.status === "solo_pool");
            const started = ms.some((m) => m.category_id === c.id && (m.status !== "scheduled" || m.sets.length > 0));
            const row = (e: HostEntry, i: number) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                <span className="w-5 font-bold text-ink-3 tabular">{i + 1}</span>
                <span className="min-w-[12rem] flex-1">
                  {e.entry_players.filter((p) => p.active).map((p) => {
                    const ct = contact.get(p.player_id);
                    return (
                      <span key={p.player_id} className="mr-3 inline-block">
                        <Link href={`/players/${p.player_id}`} className="font-semibold hover:underline">{p.players.full_name}</Link>
                        {t.sport === "padel" && <span className="text-ink-3 tabular"> {fmtRating(rating.get(p.player_id) ?? null)}</span>}
                        {ct?.phone && <a href={`tel:${ct.phone}`} className="ml-1.5 text-brand">{ct.phone}</a>}
                      </span>
                    );
                  })}
                </span>
                {!locked && (
                  <>
                    <ReplacePlayer tournamentId={t.id} entryId={e.id} division={c.division}
                      players={e.entry_players.filter((p) => p.active).map((p) => ({ id: p.player_id, name: p.players.full_name }))} />
                    <EntryWithdraw entryId={e.id} label={teamName(e)} />
                  </>
                )}
              </li>
            );
            return (
              <Card key={c.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{DIVISION_LABEL[c.division]} <LevelBadge level={c.level} className="ml-1" />
                    {isPbEvent && c.format !== "groups_knockout" && <span className="ml-2 text-sm font-normal text-ink-3">{PB_FORMAT_LABEL[c.format] ?? c.format}</span>}</p>
                  <span className="text-sm text-ink-2 tabular">{c.format === "league" && isPbEvent ? "Squads are set up on the Draw tab" : `${teams.length}/${c.max_teams} ${individualCat(c) ? "players" : "teams"}${waiting.length ? ` · ${waiting.length} waiting` : ""}`}</span>
                </div>
                {!locked && (
                  <div className="flex flex-wrap items-center gap-3">
                    <ScoringSelect categoryId={c.id} scoring={c.scoring} locked={started} isAdmin={me.is_admin} />
                    <CategoryControls categoryId={c.id} tournamentId={t.id} division={c.division} level={c.level} maxTeams={c.max_teams} fee={c.entry_fee} format={c.format} />
                  </div>
                )}
                {teams.length > 0 && <ol className="divide-y divide-line rounded-xl border border-line">{teams.map(row)}</ol>}
                {waiting.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-ink-3">Waiting list: moves up automatically when a team withdraws</p>
                    <ol className="divide-y divide-line rounded-xl border border-dashed border-line">{waiting.map(row)}</ol>
                  </div>
                )}
                {pending.length > 0 && <p className="text-xs text-ink-3">{pending.length} waiting for a partner to accept</p>}
                {solo.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">
                    <span>{solo.length} in the random-teammate pool: {solo.map((e) => e.entry_players[0]?.players.full_name).join(", ")}</span>
                    {!locked && <PairPool categoryId={c.id} />}
                  </div>
                )}
                {!locked && (isPbEvent && c.format === "league" ? null
                  : individualCat(c) ? <AddSingle tournamentId={t.id} categoryId={c.id} division={c.division} />
                  : <AddTeam tournamentId={t.id} categoryId={c.id} division={c.division} />)}
              </Card>
            );
          })}
          {!locked && <AddCategory tournamentId={t.id} existing={categories.map((c) => `${c.division}:${c.level}`)} />}
        </div>
      )}

      {tab === "draw" && (
        <div className="space-y-4">
          {t.status === "draft" && <Notice>Open the tournament (registration) before making draws.</Notice>}
          {categories.map((c) => {
            const d = drawList.find((x) => x.category_id === c.id);
            const n = all.filter((e) => e.category_id === c.id && e.status === "confirmed").length;
            const label = (eid: string | null) => (eid ? nameOf.get(eid) ?? "?" : "");
            const catMs = ms.filter((m) => m.category_id === c.id);
            if (isPbEvent && NO_DRAW.includes(c.format)) {
              const x = pb.byCat[c.id] ?? {};
              return (
                <Card key={c.id} className="space-y-4 p-4">
                  <p className="font-bold">{categoryLabel(c.division, c.level)} <span className="text-sm font-normal text-ink-3">· {PB_FORMAT_LABEL[c.format]}{c.format !== "league" ? ` · ${n} players` : ""}</span></p>
                  {SOCIAL.includes(c.format) && (
                    <SocialAdmin categoryId={c.id} format={c.format} players={n} rows={x.social ?? []} locked={locked || t.status === "draft"}
                      matches={catMs.filter((m) => m.stage === "americano" && m.status !== "voided")} />
                  )}
                  {c.format === "ladder" && x.ladder && (
                    <LadderAdmin categoryId={c.id} positions={x.ladder.positions} challenges={x.ladder.challenges}
                      range={c.ladder_range} days={c.ladder_days} locked={locked || t.status === "draft"} />
                  )}
                  {c.format === "league" && x.league && (
                    <LeagueAdmin tournamentId={t.id} categoryId={c.id} squads={x.league.squads} ties={x.league.ties} table={x.league.table}
                      rubbers={c.league_rubbers} startsOn={t.starts_on} locked={locked}
                      decider={{ ...(c.league_decider_rules ? pbRules(c.league_decider_rules) : { points: 11, win_by: 2 }), system: c.league_decider_system, team: c.league_decider_team }} />
                  )}
                </Card>
              );
            }
            return (
              <Card key={c.id} className="space-y-4 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{categoryLabel(c.division, c.level)} <span className="text-sm font-normal text-ink-3">· {n} teams</span></p>
                  {d && <Pill tone={d.status === "published" ? "brand" : "warn"}>{d.status === "published" ? "Published" : "Draft: only you can see it"}</Pill>}
                </div>
                {(!d || d.status === "draft") && !locked && <GenerateDraw categoryId={c.id} teams={n} hasDraft={!!d} pickleballFormat={isPbEvent ? c.format : undefined} />}
                {d && (
                  <>
                    {d.health?.matches ? (
                      <div className={cx("rounded-xl px-3 py-2 text-sm", (d.health.lopsided ?? 0) > 0 ? "bg-warn-soft text-warn" : "bg-brand-soft text-brand")}>
                        Competitiveness {Math.round((d.health.mean_competitiveness ?? 0) * 100)}% ·{" "}
                        {d.health.lopsided ? `${d.health.lopsided} likely one-sided match(es)` : "no one-sided matches expected"}
                        {d.health.provisional_matches ? ` · ${d.health.provisional_matches} involve provisional ratings (seeding less certain)` : ""}
                      </div>
                    ) : null}
                    {d.status === "draft" && !locked && (
                      <ArrangeDraw drawId={d.id} format={d.format} startOpen={d.seeding === "custom"}
                        teams={[...d.draw_entries].sort((a, b) => (a.group_label ?? "").localeCompare(b.group_label ?? "") || a.seed - b.seed)
                          .map((e) => ({ id: e.entry_id, name: label(e.entry_id), group: e.group_label }))}
                        slots={d.bracket_nodes.filter((nd) => nd.round === 1).sort((a, b) => a.idx - b.idx)
                          .flatMap((nd) => (["a", "b"] as const).map((side) => ({ node: nd.id, side, label: nd.label, entry: side === "a" ? nd.entry_a : nd.entry_b })))} />
                    )}
                    <DrawSheet draft={d.status === "draft"} event={event} teams={teamNames}
                      category={{ id: c.id, division: c.division, level: c.level, scoring: c.scoring }}
                      ms={ms.filter((m) => m.draw_id === d.id)}
                      d={{ id: d.id, category_id: d.category_id, format: d.format, qualifiers: d.qualifiers, seeding: d.seeding, entries: d.draw_entries, nodes: d.bracket_nodes }} />
                    {pb.xb[d.id]?.length ? (
                      <ExtraBrackets nodes={pb.xb[d.id]!} names={Object.fromEntries(nameOf)} matches={ms.filter((m) => m.draw_id === d.id)}
                        scoreBase={locked ? undefined : "/host/m/"} />
                    ) : null}
                    {d.status === "draft" && !locked && (
                      <>
                        <PublishDraw drawId={d.id} startsOn={t.starts_on} courts={courtNames} />
                        <DiscardDraw drawId={d.id} />
                      </>
                    )}
                    {d.status === "published" && !locked && d.format !== "knockout" && (
                      <SwapPublishedTeams drawId={d.id}
                        teams={[...d.draw_entries].sort((a, b) => (a.group_label ?? "").localeCompare(b.group_label ?? "") || a.seed - b.seed)
                          .map((e) => ({ id: e.entry_id, name: label(e.entry_id), group: e.group_label }))} />
                    )}
                    {d.status === "published" && !locked && (
                      <KnockoutEditor format={d.format} nodes={d.bracket_nodes} names={Object.fromEntries(nameOf)} />
                    )}
                    {d.status === "published" && !locked && <UnpublishDraw drawId={d.id} />}
                  </>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {tab === "matchday" && (
        locked ? <Notice>Results are locked.</Notice> : (
          <div className="space-y-4">
            <MatchDay tournamentId={t.id} initial={ms} courts={courtNames} />
            <ShiftSchedule tournamentId={t.id} courts={allCourts} />
          </div>
        )
      )}

      {tab === "formats" && (
        locked ? <Notice>Results are locked.</Notice> : (
          <FormatSettings categories={categories.map((c) => ({
            id: c.id, name: categoryLabel(c.division, c.level), group: c.scoring, knockout: c.knockout_scoring, semi: c.semi_scoring, final: c.final_scoring,
          }))} />
        )
      )}

      {tab === "food" && (
        <FoodPartners
          tournament={{ id: t.id, name: t.name, dates: fmtDateRange(t.starts_on, t.ends_on), host: hostName, over: locked || t.status === "completed" }}
          invites={foodInvites} stalls={foodStalls} />
      )}

      {tab === "brands" && (
        <Brands
          tournament={{ id: t.id, name: t.name, dates: fmtDateRange(t.starts_on, t.ends_on), host: hostName, over: t.status === "submitted" || t.status === "cancelled" }}
          sponsors={sponsors} />
      )}

      {tab === "matches" && (
        <div className="space-y-4">
          {!locked && categories.map((c) => {
            const teams = all.filter((e) => e.category_id === c.id && e.status === "confirmed");
            return teams.length >= 2 && !(isPbEvent && NO_DRAW.includes(c.format)) ? (
              <div key={c.id} className="text-sm">
                <span className="font-semibold">{categoryLabel(c.division, c.level)}: </span>
                <MatchCreator categoryId={c.id} teams={teams.map((e) => ({ id: e.id, name: teamName(e) }))} defaultDate={t.starts_on} />
              </div>
            ) : null;
          })}
          {!locked && ms.some((m) => m.status === "scheduled") && (
            <ShiftSchedule tournamentId={t.id} courts={[...new Set([...courtNames, ...ms.map((x) => x.court).filter(Boolean)])]} />
          )}
          <Section title={`Matches (${ms.length})`}>
            {ms.length ? (
              <Card className="divide-y divide-line">
                {ms.map((m) => {
                  const cat = m.tournament_categories;
                  const A = sideName(m, "a"), B = sideName(m, "b");
                  return (
                    <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{A} <span className="text-ink-3">vs</span> {B}</span>
                        <span className="block text-xs text-ink-3">
                          {[cat && categoryLabel(cat.division, cat.level), m.round_label, m.court, m.scheduled_at && fmtTime(m.scheduled_at)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="tabular text-ink-2">{m.sets.map((s) => s.join("-")).join(", ") || "—"}</span>
                      {m.status === "live" ? <LiveBadge /> : <Pill tone={m.status === "final" ? "brand" : "neutral"}>{m.status === "final" ? "Final" : m.status === "voided" ? "Voided" : "Scheduled"}</Pill>}
                      {!locked && m.status !== "voided" && (
                        <>
                          <Link href={`/host/m/${m.id}`} className="rounded-lg bg-brand px-3 py-1.5 font-semibold text-brand-ink">
                            {m.status === "scheduled" ? "Start" : m.status === "live" ? "Score" : "Edit"}
                          </Link>
                          <MatchResultMenu m={{ id: m.id, status: m.status, result: m.result, teamA: A, teamB: B }} />
                          {m.status === "scheduled" && (
                            <TimePicker matchId={m.id} scheduledAt={m.scheduled_at} videoUrl={m.video_url} defaultDate={t.starts_on} />
                          )}
                          {m.status !== "final" && (
                            <CourtPicker matchId={m.id} court={m.court} videoUrl={m.video_url}
                              courts={[...new Set([...courtNames, ...ms.map((x) => x.court).filter(Boolean)])]} />
                          )}
                        </>
                      )}
                      {locked && <Link href={`/host/m/${m.id}`} className="font-semibold text-brand">Video</Link>}
                      {!locked && m.status === "scheduled" && !m.draw_id && <DeleteMatch matchId={m.id} />}
                    </div>
                  );
                })}
              </Card>
            ) : <p className="text-sm text-ink-2">No matches yet. Publish a draw (Draw tab), or add matches by hand above.</p>}
          </Section>
        </div>
      )}
        </div>
      </div>
    </div>
  );
}

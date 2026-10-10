import Link from "next/link";
import { notFound } from "next/navigation";
import { NotAllowed } from "@/components/not-allowed";
import { Card, cx, LevelBadge, LiveBadge, Notice, PageHeader, Pill, Section } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import {
  categoryLabel, DIVISION_LABEL, type Division, fmtDateRange, fmtRating, fmtTime, type Level, LEVEL_ORDER, STATUS_LABEL,
} from "@/lib/format";
import { MATCH_SELECT, type MatchRow, type Scoring } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { AddCategory, CategoryControls, DeleteMatch, DetailsEditor, EntryWithdraw, MatchCreator, PairPool, StatusControls } from "./controls";
import { type DrawData, DrawSheet, type TeamNames } from "@/components/tournament-live";
import {
  AddTeam, ArrangeDraw, CourtsEditor, DiscardDraw, EventTools, GenerateDraw, MatchDay, MatchResultMenu, PublishDraw, ReplacePlayer,
  CourtPicker, KnockoutEditor, ScorersEditor, ScoringSelect, ShiftSchedule, SwapPublishedTeams, TimePicker, UnpublishDraw,
} from "./tools";

export const metadata = { title: "Manage tournament" };

export type HostEntry = {
  id: string; category_id: string; status: string; created_at: string;
  entry_players: { player_id: string; active: boolean; players: { id: string; full_name: string } }[];
};

const TABS = [
  ["overview", "Overview"], ["entrants", "Entrants"], ["draw", "Draw"], ["matchday", "Match day"], ["matches", "All matches"],
] as const;
type Tab = (typeof TABS)[number][0];

export default async function ManageTournament({ params, searchParams }: PageProps<"/host/t/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await getWhoami();
  if (!me.is_host) return <NotAllowed role="host" signedIn={me.signed_in} />;
  const supabase = await createClient();
  const { data: t } = await supabase.from("tournaments")
    .select("id, name, venue, description, starts_on, ends_on, status, recognised, registration_closes_at, host_user, stream_url, cancel_reason")
    .eq("id", id).maybeSingle();
  if (!t) notFound();
  const { data: { user } } = await supabase.auth.getUser();
  if (t.host_user !== user?.id && !me.is_admin) return <NotAllowed role="host" signedIn />;
  const tab: Tab = (TABS.find(([k]) => k === sp.tab)?.[0]) ?? (t.status === "live" ? "matchday" : "overview");

  const [cats, entries, matches, draws, courts, scorers] = await Promise.all([
    supabase.from("tournament_categories").select("id, division, level, max_teams, entry_fee, format, scoring").eq("tournament_id", id),
    supabase.from("entries").select("id, category_id, status, created_at, entry_players(player_id, active, players(id, full_name))")
      .eq("tournament_id", id).in("status", ["confirmed", "waitlisted", "solo_pool", "pending_partner"]).order("created_at"),
    supabase.from("matches").select(MATCH_SELECT).eq("tournament_id", id).order("scheduled_at", { nullsFirst: false }).limit(1000),
    supabase.from("draws").select("id, category_id, format, qualifiers, seeding, status, health, draw_entries(entry_id, seed, pair_rating, provisional, group_label), bracket_nodes(id, round, idx, label, source_a, source_b, entry_a, entry_b, match_id, winner_entry)")
      .eq("tournament_id", id),
    supabase.from("tournament_courts").select("name, stream_url, sort").eq("tournament_id", id).order("sort"),
    supabase.from("tournament_scorers").select("email, match_ids, courts").eq("tournament_id", id),
  ]);
  type Cat = { id: string; division: Division; level: Level; max_teams: number; entry_fee: number; format: string; scoring: Scoring };
  const categories = ((cats.data ?? []) as Cat[])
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

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/host", label: "Host" }} title={t.name}
        sub={<span>{fmtDateRange(t.starts_on, t.ends_on)} · {t.venue || "Hyderabad"} · <Link className="text-brand" href={`/tournaments/${t.id}`}>Public page</Link></span>} />

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          {t.status === "live" ? <LiveBadge /> : <Pill tone={t.status === "cancelled" ? "danger" : "brand"}>{STATUS_LABEL[t.status]}</Pill>}
          {t.recognised ? <Pill tone="brand">Counts toward ratings</Pill> : t.status === "submitted" ? <Pill tone="warn">Waiting for admin review</Pill> : null}
        </div>
        {t.status === "cancelled" && <Notice tone="danger">Cancelled: {t.cancel_reason}</Notice>}
        <StatusControls tournamentId={t.id} status={t.status} />
      </Card>

      <nav className="-mx-4 overflow-x-auto px-4" aria-label="Manage">
        <div className="flex w-max gap-1.5">
          {TABS.map(([k, label]) => (
            <Link key={k} href={`/host/t/${t.id}?tab=${k}`} aria-current={tab === k ? "page" : undefined}
              className={cx("rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap",
                tab === k ? "bg-ink text-bg" : "border border-line bg-surface text-ink-2")}>{label}</Link>
          ))}
        </div>
      </nav>

      {tab === "overview" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            {!locked && <Card className="p-4"><DetailsEditor t={t} /></Card>}
            <CourtsEditor tournamentId={t.id} courts={courts.data ?? []} streamUrl={t.stream_url} />
            {!locked && (
              <ScorersEditor tournamentId={t.id}
                scorers={(scorers.data ?? []).map((s) => ({ email: s.email as string, match_ids: (s.match_ids ?? []) as string[], courts: (s.courts ?? []) as string[] }))}
                courts={[...new Set([...courtNames, ...ms.map((m) => m.court).filter(Boolean)])]}
                matches={ms.filter((m) => m.status === "scheduled" || m.status === "live").map((m) => ({
                  id: m.id,
                  label: [m.court, m.scheduled_at && fmtTime(m.scheduled_at), m.round_label,
                    `${m.a1p.full_name.split(" ")[0]} & ${m.a2p.full_name.split(" ")[0]} v ${m.b1p.full_name.split(" ")[0]} & ${m.b2p.full_name.split(" ")[0]}`]
                    .filter(Boolean).join(" · "),
                }))} />
            )}
          </div>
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
                <span className="min-w-0 flex-1">
                  {e.entry_players.filter((p) => p.active).map((p) => {
                    const ct = contact.get(p.player_id);
                    return (
                      <span key={p.player_id} className="mr-3 inline-block">
                        <Link href={`/players/${p.player_id}`} className="font-semibold hover:underline">{p.players.full_name}</Link>
                        <span className="text-ink-3 tabular"> {fmtRating(rating.get(p.player_id) ?? null)}</span>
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
                  <p className="font-bold">{DIVISION_LABEL[c.division]} <LevelBadge level={c.level} className="ml-1" /></p>
                  <span className="text-sm text-ink-2 tabular">{teams.length}/{c.max_teams} teams{waiting.length ? ` · ${waiting.length} waiting` : ""}</span>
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
                {!locked && <AddTeam tournamentId={t.id} categoryId={c.id} division={c.division} />}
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
            return (
              <Card key={c.id} className="space-y-4 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{categoryLabel(c.division, c.level)} <span className="text-sm font-normal text-ink-3">· {n} teams</span></p>
                  {d && <Pill tone={d.status === "published" ? "brand" : "warn"}>{d.status === "published" ? "Published" : "Draft: only you can see it"}</Pill>}
                </div>
                {(!d || d.status === "draft") && !locked && <GenerateDraw categoryId={c.id} teams={n} hasDraft={!!d} />}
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
            <ShiftSchedule tournamentId={t.id} courts={[...new Set([...courtNames, ...ms.map((x) => x.court).filter(Boolean)])]} />
          </div>
        )
      )}

      {tab === "matches" && (
        <div className="space-y-4">
          {!locked && categories.map((c) => {
            const teams = all.filter((e) => e.category_id === c.id && e.status === "confirmed");
            return teams.length >= 2 ? (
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
                  const A = `${m.a1p.full_name} & ${m.a2p.full_name}`, B = `${m.b1p.full_name} & ${m.b2p.full_name}`;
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
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { MatchCard } from "@/components/match-card";
import { Card, cx, Empty, LevelBadge, LiveBadge, Pill } from "@/components/ui";
import { LiveScoreRows, shortName } from "@/components/live-score";
import { categoryLabel, DIVISION_LABEL, type Division, fmtTime, type Level, pairName, youtubeId } from "@/lib/format";
import { type MatchRow, RESULT_LABEL, type Scoring , sideName} from "@/lib/queries";
import { groupTable, scoringLabel } from "@/lib/scoring";
import { isPb } from "@/lib/pickleball";
import { useLiveMatches } from "@/lib/use-live-matches";

export interface LiveCategory { id: string; division: Division; level: Level; scoring: Scoring }
export interface DrawEntryRow { entry_id: string; seed: number; pair_rating: number; provisional: boolean; group_label: string | null }
export interface BracketNodeRow {
  id: string; round: number; idx: number; label: string; source_a: string | null; source_b: string | null;
  entry_a: string | null; entry_b: string | null; match_id: string | null; winner_entry: string | null;
}
export interface DrawData {
  id: string; category_id: string; format: "groups_knockout" | "knockout" | "round_robin"; qualifiers: number;
  seeding: "snake" | "banded" | "random" | "custom";
  entries: DrawEntryRow[]; nodes: BracketNodeRow[];
}
export interface EventInfo { name: string; dates: string; venue: string }
export interface Court { name: string; stream_url: string | null }
export type TeamNames = Record<string, string[]>;            // entry id → player names

type Tab = "overview" | "draw" | "standings" | "courts" | "scorecard" | "teams";

export function TournamentLive(props: {
  tournamentId: string;
  status: string;
  streamUrl: string | null;
  initialTab: Tab;
  initialMatches: MatchRow[];
  categories: LiveCategory[];
  draws: DrawData[];
  teams: TeamNames;
  courts: Court[];
  event: EventInfo;
  overview: ReactNode;
  teamsPanel: ReactNode;
  /** pickleball Americano / Mexicano / ladder / league boards */
  competition?: ReactNode;
  competitionLabel?: string;
  /** extra brackets (plate, losers' bracket) shown under a draw */
  drawExtras?: Record<string, ReactNode>;
}) {
  const { rows } = useLiveMatches(props.initialMatches, { kind: "tournament", id: props.tournamentId });
  const router = useRouter();

  // A match appearing/disappearing means the draw moved on (a group finished,
  // a winner advanced): refresh the server data for bracket nodes and names.
  const count = useRef(rows.length);
  useEffect(() => {
    if (rows.length !== count.current) { count.current = rows.length; router.refresh(); }
  }, [rows.length, router]);

  const tabs: { key: Tab; label: string; show: boolean }[] = [
    { key: "overview", label: "Overview", show: true },
    { key: "courts", label: props.status === "live" ? "Live courts" : "Courts", show: rows.length > 0 || props.courts.length > 0 },
    { key: "standings", label: props.competitionLabel ?? "Standings", show: !!props.competition },
    { key: "draw", label: "Draw", show: props.draws.length > 0 },
    { key: "scorecard", label: "Scorecard", show: rows.some((m) => m.status === "final") },
    { key: "teams", label: "Teams", show: true },
  ];
  const visible = tabs.filter((t) => t.show);
  const [tab, setTab] = useState<Tab>(visible.some((t) => t.key === props.initialTab) ? props.initialTab : "overview");

  function go(t: Tab) {
    setTab(t);
    const u = new URL(window.location.href);
    u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u);
  }

  const liveCount = rows.filter((m) => m.status === "live").length;

  return (
    <div className="space-y-5">
      <div className="-mx-4 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max gap-1" role="tablist">
          {visible.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => go(t.key)}
              className={cx("-mb-px flex min-h-12 items-center gap-1.5 border-b-2 px-3.5 text-[15px] font-semibold whitespace-nowrap",
                tab === t.key ? "border-brand text-ink" : "border-transparent text-ink-3 hover:text-ink")}>
              {t.label}
              {t.key === "courts" && liveCount > 0 && <span className="live-dot inline-block h-2 w-2 rounded-full bg-live" aria-label={`${liveCount} live`} />}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" && props.overview}
      {tab === "courts" && <CourtsPanel rows={rows} courts={props.courts} streamUrl={props.streamUrl} />}
      {tab === "draw" && <DrawPanel rows={rows} draws={props.draws} categories={props.categories} teams={props.teams} event={props.event} extras={props.drawExtras} />}
      {tab === "standings" && props.competition}
      {tab === "scorecard" && <ScorecardPanel rows={rows} categories={props.categories} />}
      {tab === "teams" && props.teamsPanel}
    </div>
  );
}

// ── courts: what's on every court right now ─────────────────────────────
const short = shortName;

function CourtsPanel({ rows, courts, streamUrl }: { rows: MatchRow[]; courts: Court[]; streamUrl: string | null }) {
  const names = useMemo(() => {
    const listed = courts.map((c) => c.name);
    const extra = [...new Set(rows.map((m) => m.court).filter((c) => c && !listed.includes(c)))].sort();
    return [...listed, ...extra];
  }, [courts, rows]);
  const stream = (n: string) => courts.find((c) => c.name === n)?.stream_url ?? null;

  if (!names.length) {
    return <Empty title="No courts yet">The host assigns courts when the draw is published.</Empty>;
  }
  return (
    <div className="space-y-4">
      {streamUrl && <StreamButton url={streamUrl} label="Watch the event stream" />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {names.map((n) => {
          const onCourt = rows.filter((m) => m.court === n);
          const lives = onCourt.filter((m) => m.status === "live");
          const live = lives[0];
          const next = onCourt.filter((m) => m.status === "scheduled")
            .sort((a, b) => (a.scheduled_at ?? "~").localeCompare(b.scheduled_at ?? "~"))[0];
          const last = onCourt.filter((m) => m.status === "final")
            .sort((a, b) => (b.finished_at ?? "").localeCompare(a.finished_at ?? ""))[0];
          return (
            <Card key={n} className={cx("overflow-hidden", live && "border-live/40")}>
              <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2 px-4 py-2.5">
                <p className="font-bold">{n}</p>
                <div className="flex items-center gap-2">
                  {live && <LiveBadge />}
                  {stream(n) && <a href={stream(n)!} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-brand">▶ Watch</a>}
                </div>
              </div>
              {lives.length > 1 && (
                <p className="border-b border-line bg-live-soft px-4 py-2 text-xs font-semibold text-live">
                  {lives.length} matches are marked live on {n}. The scorer of the one that isn&apos;t here should change its court.
                </p>
              )}
              {live ? <div className="divide-y divide-line">{lives.map((x) => <CourtScore key={x.id} m={x} />)}</div> : (
                <p className="px-4 py-5 text-sm text-ink-2">{next ? "Between matches" : "No more matches scheduled on this court"}</p>
              )}
              <div className="space-y-1 border-t border-line px-4 py-2.5 text-xs text-ink-2">
                {next && (
                  <p><span className="font-semibold text-ink">Next{next.scheduled_at ? ` · ${fmtTime(next.scheduled_at)}` : ""}:</span>{" "}
                    {sideName(next, "a", short)} v {sideName(next, "b", short)}</p>
                )}
                {last && (
                  <p><span className="font-semibold text-ink">Last:</span>{" "}
                    {sideName(last, "a", short)} v {sideName(last, "b", short)}
                    {" "}<span className="tabular">{last.sets.map((s) => s.join("-")).join(", ")}</span></p>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function CourtScore({ m }: { m: MatchRow }) {
  const cat = m.tournament_categories;
  return (
    <div className="space-y-2 px-4 py-4">
      <p className="text-xs text-ink-3">{[cat && categoryLabel(cat.division, cat.level), m.round_label].filter(Boolean).join(" · ")}</p>
      <LiveScoreRows m={m} />
    </div>
  );
}

function StreamButton({ url, label }: { url: string; label: string }) {
  const vid = youtubeId(url);
  return (
    <Card className="overflow-hidden">
      {vid ? (
        <div className="relative aspect-video">
          <iframe className="absolute inset-0 h-full w-full" src={`https://www.youtube-nocookie.com/embed/${vid}`}
            title={label} loading="lazy" allowFullScreen allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share" />
        </div>
      ) : null}
      <a href={url} target="_blank" rel="noopener noreferrer" className="block px-4 py-3 text-sm font-semibold text-brand">▶ {label} ↗</a>
    </Card>
  );
}

// ── draw sheet ───────────────────────────────────────────────────────────
function DrawPanel({ rows, draws, categories, teams, event, extras }: { rows: MatchRow[]; draws: DrawData[]; categories: LiveCategory[]; teams: TeamNames; event: EventInfo; extras?: Record<string, ReactNode> }) {
  const ordered = categories.filter((c) => draws.some((d) => d.category_id === c.id));
  const [cat, setCat] = useState(ordered[0]?.id ?? "");
  const d = draws.find((x) => x.category_id === cat);
  const c = categories.find((x) => x.id === cat);
  if (!d || !c) return <Empty title="No draw published yet" />;

  return (
    <div className="space-y-5">
      {ordered.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Category">
          {ordered.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={x.id === cat} onClick={() => setCat(x.id)}
              className={cx("min-h-10 rounded-full border px-3.5 text-sm font-semibold", x.id === cat ? "border-ink bg-ink text-bg" : "border-line text-ink")}>
              {categoryLabel(x.division, x.level)}
            </button>
          ))}
        </div>
      )}
      <DrawSheet d={d} category={c} ms={rows.filter((m) => m.draw_id === d.id)} teams={teams} event={event} />
      {extras?.[d.id]}
    </div>
  );
}

const FORMAT_LABEL: Record<DrawData["format"], string> = {
  groups_knockout: "Groups + knockout", knockout: "Knockout", round_robin: "Round robin",
};
const SEEDING_LABEL: Record<DrawData["seeding"], string> = {
  snake: "Seeded by pair rating", banded: "Seeded by pair rating", random: "Random draw", custom: "Draw set by the host",
};
const seeded = (d: DrawData) => d.seeding === "snake" || d.seeding === "banded";

/** One category's draw, as the public sees it. Also used for the host's draft preview. */
export function DrawSheet({ d, category: c, ms, teams, event, draft }: {
  d: DrawData; category: LiveCategory; ms: MatchRow[]; teams: TeamNames; event: EventInfo; draft?: boolean;
}) {
  const team = (id: string | null) => (id ? (teams[id] ?? ["?"]).map(short).join(" & ") : "");
  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-2xl bg-ink text-bg">
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] opacity-60">{draft ? "Draft draw · only you can see this" : "Official draw"}</p>
            <p className="truncate text-xl font-black uppercase tracking-wide">{event.name}</p>
            <p className="text-sm opacity-75">{event.dates}{event.venue ? ` · ${event.venue}` : ""}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-lg font-black uppercase tracking-wide">{categoryLabel(c.division, c.level)}</p>
            <p className="text-xs opacity-75">{FORMAT_LABEL[d.format]} · {d.entries.length} teams · {SEEDING_LABEL[d.seeding]}</p>
          </div>
        </div>
        <div className="h-1 bg-brand" />
      </div>
      <p className="text-xs text-ink-3">{DIVISION_LABEL[c.division]} <LevelBadge level={c.level} /> · {scoringLabel(c.scoring)}</p>

      {d.format !== "knockout" && <Groups d={d} ms={ms} scoring={c.scoring} team={team} />}
      {d.format !== "round_robin" && <Bracket d={d} ms={ms} teams={teams} />}
    </div>
  );
}

function Groups({ d, ms, scoring, team }: { d: DrawData; ms: MatchRow[]; scoring: Scoring; team: (id: string | null) => string }) {
  const labels = [...new Set(d.entries.map((e) => e.group_label).filter(Boolean) as string[])].sort();
  return (
    <div className="space-y-3">
    {d.format === "groups_knockout" && (
      <p className="text-xs text-ink-3">
        {isPb(scoring) ? "Ranked by wins, then point difference." : "Win = 2 pts."} Top {d.qualifiers} in each group (shaded) go through · ties: head-to-head, then game difference.
      </p>
    )}
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {labels.map((g) => {
        const es = d.entries.filter((e) => e.group_label === g);
        const gm = ms.filter((m) => m.group_label === g && m.stage === "group");
        const table = groupTable(es.map((e) => ({ entryId: e.entry_id, seed: e.seed })), gm, scoring);
        const done = gm.length > 0 && gm.every((m) => m.status === "final");
        const pb = isPb(scoring);
        return (
          <Card key={g} className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-surface-2 px-4 py-2.5">
              <p className="font-bold">{d.format === "round_robin" ? "Round robin" : `Group ${g}`}</p>
              <span className="text-xs text-ink-3">{gm.filter((m) => m.status === "final").length}/{gm.length} played{done ? " · final" : ""}</span>
            </div>
            <table className="w-full text-sm tabular">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-ink-3">
                  <th className="px-3 py-2 font-semibold">#</th><th className="py-2 font-semibold">Team</th>
                  <th className="px-1.5 py-2 text-center font-semibold" title="Played">P</th>
                  <th className="px-1.5 py-2 text-center font-semibold" title="Won">W</th>
                  <th className="px-1.5 py-2 text-center font-semibold" title="Lost">L</th>
                  <th className="px-3 py-2 text-center font-semibold" title={pb ? "Points won and lost (walkovers and retirements left out)" : undefined}>{pb ? "Points" : "Games"}</th>
                  {pb ? <th className="px-3 py-2 text-center font-semibold text-ink" title="Point difference">+/−</th>
                      : <th className="px-3 py-2 text-center font-semibold text-ink" title="2 points per win">Pts</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {table.map((r) => {
                  const q = d.format === "groups_knockout" && r.rank <= d.qualifiers;
                  return (
                    <tr key={r.entryId} className={q ? "bg-brand-soft/40" : undefined}>
                      <td className="px-3 py-2 font-bold text-ink-3">{r.rank}</td>
                      <td className="py-2 font-medium">{team(r.entryId)} {q && done && <Pill tone="brand" className="ml-1">Q</Pill>}</td>
                      <td className="px-1.5 py-2 text-center">{r.played}</td>
                      <td className="px-1.5 py-2 text-center">{r.won}</td>
                      <td className="px-1.5 py-2 text-center">{r.lost}</td>
                      <td className="px-3 py-2 text-center">{r.gamesFor}-{r.gamesAgainst}</td>
                      <td className="px-3 py-2 text-center text-base font-black">{pb ? `${r.gamesFor - r.gamesAgainst > 0 ? "+" : ""}${r.gamesFor - r.gamesAgainst}` : r.won * 2}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <ul className="divide-y divide-line border-t border-line text-xs">
              {gm.sort((a, b) => (a.scheduled_at ?? "~").localeCompare(b.scheduled_at ?? "~")).map((m) => (
                <li key={m.id}>
                  <Link href={`/matches/${m.id}`} className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2">
                    <span className="w-14 shrink-0 text-ink-3">{m.status === "live" ? <span className="font-bold text-live">LIVE</span>
                      : m.status === "final" ? "FT" : m.scheduled_at ? fmtTime(m.scheduled_at) : "TBC"}</span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className={m.winner === "a" ? "font-bold" : ""}>{team(m.entry_a)}</span>
                      <span className="text-ink-3"> v </span>
                      <span className={m.winner === "b" ? "font-bold" : ""}>{team(m.entry_b)}</span>
                    </span>
                    <span className="shrink-0 tabular text-ink-2">
                      {RESULT_LABEL[m.result] ?? (m.sets.length ? m.sets.map((s) => s.join("-")).join(" ") : m.court)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
    </div>
  );
}

function sourceText(s: string | null) {
  if (!s) return "TBD";
  if (s === "BYE") return "Bye";
  const g = s.match(/^([A-Z])(\d)$/);
  if (g) return `${g[2] === "1" ? "Winner" : g[2] === "2" ? "Runner-up" : `#${g[2]}`} Group ${g[1]}`;
  return s.replace("seed", "Seed");
}

// Same short pair names as the group tables: "Chaitanya J. & Pavan M."
const surnames = (names: string[]) => pairName(names);
const roundName = (label: string) => label.split(" · ")[0]!.replace(/ \d+$/, "");

function Bracket({ d, ms, teams }: { d: DrawData; ms: MatchRow[]; teams: TeamNames }) {
  const rounds = [...new Set(d.nodes.map((n) => n.round))].sort((a, b) => a - b);
  const byNode = new Map(ms.filter((m) => m.bracket_node).map((m) => [m.bracket_node!, m]));
  const seedOf = new Map(d.entries.map((e) => [e.entry_id, e.seed]));
  if (!rounds.length) return null;
  const line = "border-ink-3/50";

  const slot = (n: BracketNodeRow, m: MatchRow | undefined, side: "a" | "b") => {
    const entry = side === "a" ? (m?.entry_a ?? n.entry_a) : (m?.entry_b ?? n.entry_b);
    const source = side === "a" ? n.source_a : n.source_b;
    const won = (m?.winner === side) || (!!entry && n.winner_entry === entry);
    const lost = !!entry && !won && (m?.status === "final" || !!n.winner_entry);
    const score = m ? m.sets.map((s) => s[side === "a" ? 0 : 1]).join(" ") : "";
    const bye = !entry && source === "BYE";
    return (
      <div className={cx("flex h-9 items-center gap-2 px-2.5 text-[13px]", won && "bg-brand-soft/50")}>
        {seeded(d) && (
          <span className="w-5 shrink-0 text-right text-[11px] font-bold text-ink-3 tabular">
            {entry && n.round === 1 ? seedOf.get(entry) : ""}
          </span>
        )}
        <span title={entry ? (teams[entry] ?? []).join(" & ") : undefined}
          className={cx("min-w-0 flex-1 truncate",
            entry ? "font-bold" : "font-semibold text-ink-3", bye && "uppercase", lost && "font-medium text-ink-3")}>
          {entry ? surnames(teams[entry] ?? ["?"]) : bye ? "Bye" : n.round === 1 ? sourceText(source) : "TBD"}
        </span>
        <span className={cx("shrink-0 tabular", won ? "font-bold text-ink" : "text-ink-2")}>{score}</span>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold uppercase tracking-wide text-ink-3">Knockout</h3>
      <div className="-mx-4 overflow-x-auto px-4 pb-2">
        <div className="flex w-max items-stretch">
          {rounds.map((r, ri) => {
            const nodes = d.nodes.filter((n) => n.round === r).sort((a, b) => a.idx - b.idx);
            const last = ri === rounds.length - 1;
            const pairs: BracketNodeRow[][] = [];
            for (let i = 0; i < nodes.length; i += 2) pairs.push(nodes.slice(i, i + 2));
            return (
              <div key={r} className="flex w-64 flex-col">
                <p className="mb-2 h-5 text-center text-[11px] font-bold uppercase tracking-widest text-ink-3">{roundName(nodes[0]!.label)}</p>
                <div className="flex flex-1 flex-col">
                  {pairs.map((pair, pi) => (
                    <div key={pi} className="relative flex flex-1 flex-col">
                      {pair.map((n) => {
                        const m = byNode.get(n.id);
                        const box = (
                          <>
                            {slot(n, m, "a")}
                            <div className="border-t border-line" />
                            {slot(n, m, "b")}
                          </>
                        );
                        return (
                          <div key={n.id} className={cx("relative flex flex-1 flex-col justify-center pt-5 pb-2", ri > 0 && "pl-5", !last && "pr-5")}>
                            {ri > 0 && <span className={cx("absolute top-[calc(50%+6px)] left-0 w-5 border-t", line)} />}
                            {!last && <span className={cx("absolute top-[calc(50%+6px)] right-0 w-5 border-t", line)} />}
                            <div className="relative">
                              <div className="absolute inset-x-1 bottom-full flex items-center justify-between pb-0.5 text-[10px] font-semibold text-ink-3">
                                <span className="truncate">{n.label}</span>
                                {m?.status === "live" ? <span className="text-live">LIVE</span>
                                  : m?.scheduled_at && m.status === "scheduled" ? <span className="shrink-0">{fmtTime(m.scheduled_at)}{m.court ? ` · ${m.court}` : ""}</span>
                                  : m && RESULT_LABEL[m.result] ? <span>{RESULT_LABEL[m.result]}</span> : null}
                              </div>
                              <div className={cx("overflow-hidden rounded-md border bg-surface shadow-sm", m?.status === "live" ? "border-live/60" : "border-line")}>
                                {m ? <Link href={`/matches/${m.id}`} className="block hover:bg-surface-2">{box}</Link> : box}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {!last && pair.length === 2 && <span className={cx("absolute top-[calc(25%+6px)] right-0 bottom-[calc(25%-6px)] border-r", line)} />}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── scorecard: every result ──────────────────────────────────────────────
function ScorecardPanel({ rows, categories }: { rows: MatchRow[]; categories: LiveCategory[] }) {
  const finals = rows.filter((m) => m.status === "final");
  return (
    <div className="space-y-6">
      {categories.map((c) => {
        const ms = finals.filter((m) => m.category_id === c.id)
          .sort((a, b) => (b.finished_at ?? b.played_on).localeCompare(a.finished_at ?? a.played_on));
        if (!ms.length) return null;
        return (
          <section key={c.id} className="space-y-2">
            <h3 className="font-bold">{categoryLabel(c.division, c.level)} <span className="text-sm font-normal text-ink-3">· {ms.length} results</span></h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{ms.map((m) => <MatchCard key={m.id} m={m} />)}</div>
          </section>
        );
      })}
    </div>
  );
}

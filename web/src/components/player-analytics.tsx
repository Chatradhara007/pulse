import Link from "next/link";
import type { ReactNode } from "react";
import { Card, cx, Pill, Section } from "@/components/ui";
import { RATINGS_PUBLIC } from "@/lib/flags";
import { fmtDate, fmtRating, SEEDABLE_SD } from "@/lib/format";
import { MATCH_SELECT, type MatchRow, type PlayerRef } from "@/lib/queries";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/** Band edges on the 1–10 scale (rating_config: Intermediate from 4, Advanced from 6). */
const BANDS = [
  { name: "Beginner", from: 1, to: 4 },
  { name: "Intermediate", from: 4, to: 6 },
  { name: "Advanced", from: 6, to: 8 },
  { name: "Elite", from: 8, to: 10 },
] as const;
const bandOf = (r: number) => BANDS.find((b) => r < b.to)?.name ?? "Elite";

const isPickleball = (m: MatchRow) => (m.scoring ?? m.tournament_categories?.scoring ?? "").includes("pickleball");

interface EventRow { id: string; name: string; day: string; partner: string | null; won: number; lost: number; games: [number, number]; delta: number | null }

/**
 * A player's analysis page: rating with its uncertainty, rank, band, form, history,
 * results by event, partners, and where they sit among every rated player.
 * Everything is derived from finished matches and the published rating run, so a
 * brand-new player sees the same layout at zero, with what to do next.
 */
export async function PlayerAnalytics({ supabase, playerId, self = false }: { supabase: Client; playerId: string; self?: boolean }) {
  const { data: run } = await supabase.from("current_run_id").select("run_id").maybeSingle();
  const [ratingRes, allRes, histRes, matchRes] = await Promise.all([
    supabase.from("current_ratings").select("rating, sd, n_matches, n_partners, seedable").eq("player_id", playerId).maybeSingle(),
    supabase.from("current_ratings").select("player_id, rating").limit(5000),
    run?.run_id
      ? supabase.from("rating_history").select("day, rating").eq("run_id", run.run_id).eq("player_id", playerId).order("day")
      : Promise.resolve({ data: [] as { day: string; rating: number }[] }),
    supabase.from("matches").select(MATCH_SELECT)
      .or(`a1.eq.${playerId},a2.eq.${playerId},b1.eq.${playerId},b2.eq.${playerId}`)
      .eq("status", "final").order("played_on", { ascending: false }).limit(500),
  ]);

  const r = ratingRes.data;
  const rating = r ? Number(r.rating) : null;
  const sd = r ? Number(r.sd) : null;
  const all = ((allRes.data ?? []) as { player_id: string; rating: number }[]).map((x) => ({ id: x.player_id, rating: Number(x.rating) }));
  const ratingOf = new Map(all.map((x) => [x.id, x.rating]));
  const history = ((histRes.data ?? []) as { day: string; rating: number }[]).map((h) => ({ day: h.day, rating: Number(h.rating) }));
  const ms = ((matchRes.data ?? []) as unknown as MatchRow[]).filter((m) => m.result !== "cancelled");
  const padel = ms.filter((m) => !isPickleball(m));
  const pbCount = ms.length - padel.length;

  // ── per-match view from this player's side ──
  const mine = padel.map((m) => {
    const onA = m.a1p.id === playerId || m.a2p?.id === playerId;
    const partner = (onA ? [m.a1p, m.a2p] : [m.b1p, m.b2p]).find((p) => p && p.id !== playerId) ?? null;
    const opp = (onA ? [m.b1p, m.b2p] : [m.a1p, m.a2p]).filter(Boolean) as PlayerRef[];
    const gf = (m.sets ?? []).reduce((s, [a, b]) => s + (onA ? a : b), 0);
    const ga = (m.sets ?? []).reduce((s, [a, b]) => s + (onA ? b : a), 0);
    const won = m.winner === (onA ? "a" : "b");
    const oppRatings = opp.map((p) => ratingOf.get(p.id)).filter((x): x is number => x != null);
    const oppAvg = oppRatings.length === opp.length && opp.length ? oppRatings.reduce((a, b) => a + b, 0) / opp.length : null;
    return { m, partner, opp, gf, ga, won, oppAvg };
  });
  const played = mine.filter((x) => x.m.result === "played" || x.m.result === "retired");
  const gamesFor = played.reduce((s, x) => s + x.gf, 0), gamesTotal = played.reduce((s, x) => s + x.gf + x.ga, 0);
  const wins = mine.filter((x) => x.won).length;
  const partners = new Map<string, { p: PlayerRef; n: number; w: number }>();
  for (const x of mine) if (x.partner) {
    const e = partners.get(x.partner.id) ?? { p: x.partner, n: 0, w: 0 };
    e.n += 1; e.w += x.won ? 1 : 0; partners.set(x.partner.id, e);
  }
  const events = new Set(mine.map((x) => x.m.tournament_id));
  const best = mine.filter((x) => x.won && x.oppAvg != null).sort((a, b) => b.oppAvg! - a.oppAvg!)[0];
  const form = mine.slice(0, 10);

  // ── rank, percentile, 30-day change ──
  const ranked = [...all].sort((a, b) => b.rating - a.rating);
  const rank = rating != null ? ranked.findIndex((x) => x.id === playerId) + 1 : 0;
  const ahead = rating != null && all.length > 1 ? Math.round((all.filter((x) => x.rating < rating).length / (all.length - 1)) * 100) : null;
  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const before = [...history].reverse().find((h) => h.day <= cutoff);
  const change30 = rating != null && history.length ? rating - (before?.rating ?? history[0]!.rating) : null;

  // ── results by event, newest first, with the rating move that event caused ──
  const byEvent = new Map<string, EventRow>();
  for (const x of mine) {
    const id = x.m.tournament_id;
    const e = byEvent.get(id) ?? { id, name: x.m.tournaments?.name ?? "Event", day: x.m.played_on, partner: null, won: 0, lost: 0, games: [0, 0] as [number, number], delta: null };
    if (x.m.played_on > e.day) e.day = x.m.played_on;
    e.partner ??= x.partner?.full_name ?? null;
    if (x.won) e.won += 1; else e.lost += 1;
    e.games[0] += x.gf; e.games[1] += x.ga;
    byEvent.set(id, e);
  }
  const eventRows = [...byEvent.values()].sort((a, b) => b.day.localeCompare(a.day));
  for (const e of eventRows) {
    const i = history.findIndex((h) => h.day >= e.day);
    if (i > 0) e.delta = history[i]!.rating - history[i - 1]!.rating;
    else if (i === 0) e.delta = null;   // first rated event: no earlier point to compare
  }

  const status = rating == null ? { label: "Unrated", tone: "neutral" as const }
    : sd! <= SEEDABLE_SD ? { label: "Seedable", tone: "brand" as const } : { label: "Provisional", tone: "warn" as const };
  const empty = !mine.length;

  const ratingsOn = RATINGS_PUBLIC;
  return (
    <div className="space-y-6">
      {ratingsOn && <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* rating card */}
        <Card className="space-y-5 p-5 md:p-6">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">PULSE rating</p>
            <Pill tone={status.tone}>{status.label}</Pill>
          </div>
          <div className="flex items-baseline gap-3">
            <span className={cx("score text-[72px] font-bold leading-[0.9] md:text-[88px]", rating == null && "text-ink-3")}>{fmtRating(rating)}</span>
            {sd != null && <span className="score text-2xl text-ink-3">± {sd.toFixed(2)}</span>}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Mini label="Rank" value={rating != null ? <>{rank}<span className="text-sm text-ink-3"> of {all.length}</span></> : "–"} />
            <Mini label="Band" value={rating != null ? bandOf(rating) : "–"} />
            <Mini label="Last 30 days" value={change30 == null ? "–" : <span className={change30 > 0 ? "text-brand" : change30 < 0 ? "text-live" : ""}>{change30 > 0 ? "+" : ""}{change30.toFixed(2)}</span>} />
          </div>
          <BandScale rating={rating} sd={sd} />
          {rating == null && (
            <p className="text-sm text-ink-2">
              {self ? "You get" : "A player gets"} a rating after {self ? "your" : "their"} first event that counts toward ratings.
            </p>
          )}
        </Card>

        {/* history */}
        <Card className="flex flex-col">
          <div className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-3.5">
            <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">Rating history</p>
            <p className="text-xs text-ink-3">{history.length ? `${history.length} rated event day${history.length === 1 ? "" : "s"}` : "no rated events yet"}</p>
          </div>
          <div className="flex-1 p-4">
            <HistoryChart points={history} sd={sd} />
          </div>
          <p className="border-t border-line px-5 py-3 text-xs text-ink-2">
            The shaded band is how sure the system is today ({sd != null ? `± ${sd.toFixed(2)}` : "no rating yet"}). It narrows as {self ? "you play" : "they play"} more opponents with more partners.
          </p>
        </Card>
      </div>}

      {/* headline numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(!ratingsOn || rating == null) && <Tile label="Win rate" value={mine.length ? `${Math.round((wins / mine.length) * 100)}%` : "–"} note={`${wins} won · ${mine.length - wins} lost`} />}
        <Tile label="Matches played" value={mine.length} note={`across ${events.size} event${events.size === 1 ? "" : "s"}`} />
        <Tile label="Games won" value={gamesTotal ? `${Math.round((gamesFor / gamesTotal) * 100)}%` : "–"} note={gamesTotal ? `${gamesFor} of ${gamesTotal}` : "no games yet"} />
        <Tile label="Different partners" value={partners.size} note={ratingsOn ? "more is better for the rating" : `${partners.size ? Math.round(mine.length / partners.size * 10) / 10 : 0} matches per partner`} />
        {ratingsOn && rating != null && <Tile label="Strongest pair beaten" value={best ? best.oppAvg!.toFixed(2) : "–"}
          note={best ? `${best.m.tournaments?.name ?? "Event"}, ${fmtDate(best.m.played_on, { day: "numeric", month: "short" })}` : "a win over a rated pair shows here"} />}
      </div>

      {/* form */}
      <Card className="flex flex-wrap items-center gap-3 px-5 py-3.5">
        <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">Form</p>
        {form.length ? (
          <div className="flex flex-wrap gap-1.5" aria-label="Last matches, newest first">
            {form.map((x) => (
              <Link key={x.m.id} href={`/matches/${x.m.id}`} title={`${x.won ? "Won" : "Lost"} ${x.gf}–${x.ga} · ${x.m.tournaments?.name ?? ""}`}
                className={cx("grid h-7 w-7 place-items-center rounded-md text-xs font-bold", x.won ? "bg-brand text-brand-ink" : "bg-surface-2 text-ink-2")}>
                {x.won ? "W" : "L"}
              </Link>
            ))}
          </div>
        ) : <p className="text-sm text-ink-3">Last 10 results appear here, newest first.</p>}
        {pbCount > 0 && <span className="ml-auto text-xs text-ink-3">+ {pbCount} pickleball match{pbCount === 1 ? "" : "es"} (not rated)</span>}
      </Card>

      <div className={cx("grid gap-4", ratingsOn && "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]")}>
        {/* results by event */}
        <Card className="overflow-hidden">
          <p className="border-b border-line px-5 py-3.5 text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">Recent results</p>
          {eventRows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-[11px] uppercase tracking-wide text-ink-3">
                  <tr><th className="px-5 py-2.5 font-semibold">Event</th><th className="px-3 py-2.5 font-semibold">Partner</th><th className="px-3 py-2.5 text-right font-semibold">W–L</th><th className="px-3 py-2.5 text-right font-semibold">Games</th>{ratingsOn && <th className="px-5 py-2.5 text-right font-semibold">Rating</th>}</tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {eventRows.slice(0, 12).map((e) => (
                    <tr key={e.id}>
                      <td className="px-5 py-3"><Link href={`/tournaments/${e.id}`} className="font-semibold hover:underline">{e.name}</Link><div className="text-xs text-ink-3">{fmtDate(e.day, { day: "numeric", month: "short" })}</div></td>
                      <td className="px-3 py-3 text-ink-2">{e.partner ?? "–"}</td>
                      <td className="score px-3 py-3 text-right font-bold">{e.won}–{e.lost}</td>
                      <td className="score px-3 py-3 text-right">{e.games[0]}–{e.games[1]}</td>
                      {ratingsOn && <td className={cx("score px-5 py-3 text-right font-bold", e.delta == null ? "text-ink-3" : e.delta >= 0 ? "text-brand" : "text-live")}>
                        {e.delta == null ? "–" : `${e.delta >= 0 ? "+" : ""}${e.delta.toFixed(2)}`}
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-8 text-sm text-ink-2">
              No finished matches yet. {self ? <>Results show here after your first event. <Link href="/tournaments" className="font-semibold text-brand">Find a tournament →</Link></> : "Results show here after their first event."}
            </div>
          )}
        </Card>

        {/* where you sit */}
        {ratingsOn && <Card className="flex flex-col">
          <div className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-3.5">
            <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-2">{self ? "Where you sit" : "Where they sit"}</p>
            <p className="text-xs text-ink-3">{all.length} rated player{all.length === 1 ? "" : "s"}</p>
          </div>
          <div className="space-y-4 p-5">
            <Distribution ratings={all.map((x) => x.rating)} me={rating} />
            <p className="text-sm text-ink-2">
              {rating == null ? "Once rated, this shows where the rating falls among every rated player in Telangana."
                : <>In the <b className="text-ink">{bandOf(rating)}</b> band{ahead != null && <>, ahead of about <b className="text-ink">{ahead}%</b> of rated players</>}.</>}
            </p>
            <p className="rounded-xl border border-dashed border-line px-4 py-3 text-xs text-ink-2">
              The rating is calculated from results and <b className="text-ink">cannot be edited by anyone</b>, including us. If a score was recorded wrongly, the host submits a correction and the rating recalculates itself.
            </p>
          </div>
        </Card>}
      </div>

      {/* partners */}
      <Section title="Partners">
        {partners.size ? (
          <Card className="divide-y divide-line">
            {[...partners.values()].sort((a, b) => b.n - a.n).slice(0, 8).map((x) => (
              <div key={x.p.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <Link href={`/players/${x.p.id}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">{x.p.full_name}</Link>
                <span className="text-ink-3">{x.n} match{x.n === 1 ? "" : "es"}</span>
                <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-surface-2 sm:block" aria-hidden>
                  <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((x.w / x.n) * 100)}%` }} />
                </div>
                <span className="score w-12 text-right font-bold">{Math.round((x.w / x.n) * 100)}%</span>
              </div>
            ))}
          </Card>
        ) : <Card className="px-5 py-6 text-sm text-ink-2">Partners and the win rate with each one show here.</Card>}
      </Section>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wide text-ink-3">{label}</p>
      <p className="score mt-0.5 text-2xl font-bold leading-tight">{value}</p>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <Card className="px-5 py-4">
      <p className="text-[13px] text-ink-2">{label}</p>
      <p className="score mt-1 text-[36px] font-bold leading-none">{value}</p>
      <p className="mt-1.5 text-xs text-ink-3">{note}</p>
    </Card>
  );
}

function BandScale({ rating, sd }: { rating: number | null; sd: number | null }) {
  const pos = (v: number) => `${Math.min(100, Math.max(0, ((v - 1) / 9) * 100))}%`;
  return (
    <div className="space-y-1.5">
      <div className="grid text-[10px] font-bold uppercase tracking-wide text-ink-3" style={{ gridTemplateColumns: BANDS.map((b) => `${b.to - b.from}fr`).join(" ") }}>
        {BANDS.map((b) => <span key={b.name} className={cx("text-center", rating != null && bandOf(rating) === b.name && "text-ink")}>{b.name}</span>)}
      </div>
      <div className="relative h-2.5" role="img" aria-label={rating == null ? "Not rated yet" : `Rating ${rating.toFixed(2)} on a 1 to 10 scale`}>
        <div className="absolute inset-0 grid gap-0.5" style={{ gridTemplateColumns: BANDS.map((b) => `${b.to - b.from}fr`).join(" ") }}>
          {BANDS.map((b) => <span key={b.name} className="rounded-sm bg-surface-2" />)}
        </div>
        {rating != null && sd != null && <>
          <span className="absolute inset-y-0 rounded-sm bg-brand/35" style={{ left: pos(rating - sd), width: `calc(${pos(rating + sd)} - ${pos(rating - sd)})` }} />
          <span className="absolute -top-1 h-[18px] w-1 -translate-x-1/2 rounded bg-brand" style={{ left: pos(rating) }} />
        </>}
      </div>
      <div className="score relative h-4 text-[11px] text-ink-3">
        {[1, 4, 6, 8, 10].map((v) => <span key={v} className="absolute -translate-x-1/2" style={{ left: pos(v) }}>{v.toFixed(1)}</span>)}
      </div>
    </div>
  );
}

/** Rating per event day, with today's uncertainty as a band around the line. */
function HistoryChart({ points, sd }: { points: { day: string; rating: number }[]; sd: number | null }) {
  const W = 640, H = 230, P = { l: 36, r: 14, t: 14, b: 28 };
  const lo = 1, hi = 10;
  const shown = points.length ? points : [];
  let yl = lo, yh = hi;
  if (shown.length) {
    const ys = shown.map((p) => p.rating);
    const s = sd ?? 0.5;
    yl = Math.max(lo, Math.floor(Math.min(...ys) - s - 0.5));
    yh = Math.min(hi, Math.ceil(Math.max(...ys) + s + 0.5));
    if (yh - yl < 3) { yl = Math.max(lo, yl - 1); yh = Math.min(hi, yh + 1); }
  } else { yl = 2; yh = 8; }
  const n = shown.length;
  const x = (i: number) => P.l + (n <= 1 ? (W - P.l - P.r) / 2 : (i / (n - 1)) * (W - P.l - P.r));
  const y = (v: number) => P.t + (1 - (v - yl) / (yh - yl)) * (H - P.t - P.b);
  const ticks = Array.from({ length: yh - yl + 1 }, (_, i) => yl + i);
  const s = sd ?? 0;
  const band = n >= 2 && s > 0
    ? `M${shown.map((p, i) => `${x(i).toFixed(1)},${y(Math.min(hi, p.rating + s)).toFixed(1)}`).join("L")}L${[...shown].reverse().map((p, j) => `${x(n - 1 - j).toFixed(1)},${y(Math.max(lo, p.rating - s)).toFixed(1)}`).join("L")}Z`
    : null;
  const line = n >= 2 ? `M${shown.map((p, i) => `${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`).join("L")}` : null;
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img"
      aria-label={n ? `Rating over ${n} event days, now ${shown[n - 1]!.rating.toFixed(2)}` : "No rating history yet"}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="var(--line)" />
          <text x={P.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">{v.toFixed(1)}</text>
        </g>
      ))}
      {band && <path d={band} fill="var(--brand)" fillOpacity="0.12" />}
      {line && <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      {shown.map((p, i) => (
        <circle key={p.day} cx={x(i)} cy={y(p.rating)} r={i === n - 1 ? 5 : 3} fill={i === n - 1 ? "var(--ball)" : "var(--brand)"} stroke="var(--brand)" strokeWidth={i === n - 1 ? 2 : 0}>
          <title>{`${fmt(p.day)}: ${p.rating.toFixed(2)}`}</title>
        </circle>
      ))}
      {n > 0 && <>
        <text x={x(0)} y={H - 8} fontSize="11" fill="var(--ink-3)" textAnchor={n === 1 ? "middle" : "start"}>{n === 1 ? fmt(shown[0]!.day) : "first event"}</text>
        {n > 1 && <text x={W - P.r} y={H - 8} fontSize="11" fill="var(--ink-3)" textAnchor="end">now</text>}
      </>}
      {n === 0 && <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="13" fill="var(--ink-3)">The line starts after the first rated event</text>}
      {n === 1 && <text x={W / 2} y={P.t + 14} textAnchor="middle" fontSize="12" fill="var(--ink-3)">One rated event so far: the line appears after the second</text>}
    </svg>
  );
}

/** Every rated player's rating in half-point buckets, this player's bucket highlighted. */
function Distribution({ ratings, me }: { ratings: number[]; me: number | null }) {
  const W = 360, H = 150, P = { l: 6, r: 6, t: 8, b: 22 };
  const lo = 1, hi = 10, step = 0.5, nb = (hi - lo) / step;
  const counts = Array.from({ length: nb }, () => 0);
  for (const r of ratings) counts[Math.min(nb - 1, Math.max(0, Math.floor((r - lo) / step)))]! += 1;
  const max = Math.max(1, ...counts);
  const bw = (W - P.l - P.r) / nb;
  const meB = me == null ? -1 : Math.min(nb - 1, Math.max(0, Math.floor((me - lo) / step)));
  const xOf = (v: number) => P.l + ((v - lo) / (hi - lo)) * (W - P.l - P.r);
  if (!ratings.length) {
    return <div className="grid h-[150px] place-items-center rounded-xl bg-surface-2 text-sm text-ink-3">No rated players yet</div>;
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Ratings of ${ratings.length} players${me != null ? `, this player at ${me.toFixed(2)}` : ""}`}>
      {counts.map((c, i) => c > 0 && (
        <rect key={i} x={P.l + i * bw + 1.5} width={bw - 3} rx="2"
          y={P.t + (1 - c / max) * (H - P.t - P.b)} height={(c / max) * (H - P.t - P.b)}
          fill={i === meB ? "var(--brand)" : "var(--line)"}>
          <title>{`${(lo + i * step).toFixed(1)}–${(lo + (i + 1) * step).toFixed(1)}: ${c} player${c === 1 ? "" : "s"}`}</title>
        </rect>
      ))}
      {me != null && <line x1={xOf(me)} x2={xOf(me)} y1={P.t - 4} y2={H - P.b} stroke="var(--brand)" strokeWidth="2" />}
      {[1, 4, 6, 8, 10].map((v) => <text key={v} x={xOf(v)} y={H - 6} fontSize="10.5" fill="var(--ink-3)" textAnchor="middle">{v}</text>)}
    </svg>
  );
}

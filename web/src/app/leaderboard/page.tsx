import Link from "next/link";
import { CountUp } from "@/components/count-up";
<<<<<<< HEAD
import { Avatar, Card, cx, Empty, FilterChips, inputCls, LinkTabs, PageHeader, Pill } from "@/components/ui";
=======
import { Avatar, Card, cx, Empty, inputCls, PageHeader, Pill } from "@/components/ui";
>>>>>>> 3e3bfabeba71a4356a29e0989733a0f2128b2203
import { RATINGS_PUBLIC } from "@/lib/flags";
import {
  type Division, fmtDate, fmtRating, type Level, plural, ratingRange, SEEDABLE_SD,
} from "@/lib/format";
import { type ResultRow, type ResultTotals, resultTableFromTotals } from "@/lib/results";
import { asSport, type Sport, SPORT_LABEL, SPORTS } from "@/lib/sports";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { cachedPublic } from "@/lib/public-cache";

export const metadata = { title: "Leaderboard" };

export default async function LeaderboardPage(props: PageProps<"/leaderboard">) {
  const sp = await props.searchParams;
  const sport = asSport(sp.sport) ?? "padel";
  // only padel has a PULSE rating; pickleball and badminton are ranked by results
  return sport === "padel" && RATINGS_PUBLIC ? <RatingBoard {...props} /> : <ResultsBoard {...props} sport={sport} />;
}

/** Padel / Pickleball / Badminton switch, shared by every board. Padel is the default, so it needs no parameter. */
function SportTabs({ sport }: { sport: Sport }) {
  return <LinkTabs label="Sport" items={SPORTS.map((k) => ({
    key: k, text: SPORT_LABEL[k], active: sport === k, href: k === "padel" ? "/leaderboard" : `/leaderboard?sport=${k}` }))} />;
}

// ── while ratings are hidden: ranked by results ─────────────────────────────
const GROUPS = [
  { key: "M", label: "Men" },
  { key: "F", label: "Women" },
  { key: "all", label: "All players" },
] as const;

type Sb = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createPublicClient>;

async function loadResults(supabase: Sb, sport: Sport) {
  const [res, cnt] = await Promise.all([
    supabase.rpc("player_results", { p_sport: sport }),
    supabase.from("matches").select("id, tournaments!inner(sport, is_test)", { count: "exact", head: true })
      .eq("status", "final").eq("tournaments.sport", sport).eq("tournaments.is_test", false),
  ]);
  if (res.error || cnt.error) throw res.error ?? cnt.error;
  return { data: res.data, count: cnt.count };
}

async function ResultsBoard({ searchParams, sport }: PageProps<"/leaderboard"> & { sport: Sport }) {
  const sp = await searchParams;
  // old links used ?d=MD / ?d=WD
  const raw = sp.g ?? (sp.d === "WD" ? "F" : sp.d === "MD" ? "M" : undefined);
  const g = GROUPS.find((x) => x.key === raw)?.key ?? "M";
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  // results are the same for everyone: shared and cached for 60 s
  const { data, count } = await cachedPublic(["results", sport], 60, (sb) => loadResults(sb, sport))
    .catch(async () => loadResults(await createClient(), sport));
  const table = resultTableFromTotals((data ?? []) as ResultTotals[]);
  const ranked = table.filter((r) => g === "all" || r.gender === g);
  const shown = q ? ranked.filter((r) => r.name.toLowerCase().includes(q)) : ranked;
  const rankOf = new Map(ranked.map((r, i) => [r.id, i + 1]));
  const matches = count ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Leaderboard" sub={matches ? `Ranked by matches won across ${plural(matches, `${SPORT_LABEL[sport]} match`, `${SPORT_LABEL[sport]} matches`)}` : undefined} />

      <div className="space-y-4">
        <SportTabs sport={sport} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FilterChips label="Players" items={GROUPS.map((x) => ({ key: x.key, text: x.label, active: g === x.key,
            href: `/leaderboard?${sport !== "padel" ? `sport=${sport}&` : ""}g=${x.key}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))} />
          <form className="w-full sm:w-64" action="/leaderboard">
            {sport !== "padel" && <input type="hidden" name="sport" value={sport} />}
            <input type="hidden" name="g" value={g} />
            <input name="q" defaultValue={q} placeholder="Search players" className={cx(inputCls, "h-9 min-h-0 rounded-full py-0 text-sm")} aria-label="Search players" />
          </form>
        </div>
      </div>

      {sport !== "padel" && (
        <p className="text-sm text-ink-2">PULSE ratings are padel only. {SPORT_LABEL[sport]} is ranked by matches won.</p>
      )}

      {!q && ranked.length >= 3 && <Podium rows={ranked.slice(0, 3)} />}

      {shown.length ? (shown.length > 3 || q || ranked.length < 3) && (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-[11px] uppercase tracking-wide text-ink-3">
              <tr>
                <th className="w-12 px-4 py-2.5 text-right font-semibold">#</th>
                <th className="px-2 py-2.5 font-semibold">Player</th>
                <th className="px-2 py-2.5 text-right font-semibold" title="Matches won">W</th>
                <th className="px-2 py-2.5 text-right font-semibold" title="Matches lost">L</th>
                <th className="hidden px-2 py-2.5 text-right font-semibold sm:table-cell">Win %</th>
                <th className="px-4 py-2.5 text-right font-semibold">Games</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(!q && ranked.length >= 3 ? shown.slice(3) : shown).slice(0, 200).map((r) => <ResultLine key={r.id} r={r} rank={rankOf.get(r.id)!} />)}
            </tbody>
          </table>
        </Card>
      ) : <Empty title={q ? `No players match “${q}”` : `No ${SPORT_LABEL[sport]} results yet`}>{q ? undefined : "Players appear here after their first finished match."}</Empty>}

      <p className="text-xs text-ink-3">
        Walkovers don&apos;t count. <Link href="/about#ratings" className="underline">About the rating</Link>
      </p>
    </div>
  );
}

function Podium({ rows }: { rows: ResultRow[] }) {
  // 2nd, 1st, 3rd so the winner stands in the middle
  const order = [rows[1]!, rows[0]!, rows[2]!];
  const place = [2, 1, 3];
  return (
    <div className="grid grid-cols-3 items-end gap-2 md:gap-4">
      {order.map((r, i) => (
        <Link key={r.id} href={`/players/${r.id}`} style={{ "--i": [0, 2, 1][i] } as React.CSSProperties}
          className={cx("rise flex flex-col items-center rounded-2xl border bg-surface px-2 text-center transition hover:border-brand/60",
            place[i] === 1 ? "border-brand/50 py-6 md:py-8" : "border-line py-4 md:py-5")}>
          <span className={cx("score mb-2 text-sm font-bold", place[i] === 1 ? "text-brand" : "text-ink-3")}>#{place[i]}</span>
          <Avatar name={r.name} size={place[i] === 1 ? 64 : 48} />
          <span className="mt-2 line-clamp-2 text-sm font-semibold md:text-base">{r.name}</span>
          <span className="score mt-1 text-2xl font-bold md:text-3xl">{r.won}<span className="text-base text-ink-3"> W</span></span>
          <span className="text-xs text-ink-3">{r.won}–{r.lost} · {r.winPct}%</span>
        </Link>
      ))}
    </div>
  );
}

function ResultLine({ r, rank }: { r: ResultRow; rank: number }) {
  return (
    <tr className="hover:bg-surface-2">
      <td className="score px-4 py-2.5 text-right text-lg font-bold text-ink-3">{rank}</td>
      <td className="px-2 py-2.5">
        <Link href={`/players/${r.id}`} className="flex items-center gap-2.5 font-semibold hover:underline">
          <Avatar name={r.name} size={30} /><span className="truncate">{r.name}</span>
        </Link>
      </td>
      <td className="score px-2 py-2.5 text-right text-base font-bold">{r.won}</td>
      <td className="score px-2 py-2.5 text-right text-base text-ink-2">{r.lost}</td>
      <td className="score hidden px-2 py-2.5 text-right text-base sm:table-cell">{r.winPct}%</td>
      <td className="score px-4 py-2.5 text-right text-base text-ink-2">{r.gamesFor}–{r.gamesAgainst}</td>
    </tr>
  );
}

// ── once ratings are released ───────────────────────────────────────────────
type Row = {
  player_id: string; rating: number; sd: number; n_matches: number; main_partner: string | null;
  players: { full_name: string; gender: "M" | "F"; city: string; player_levels: { division: Division; level: Level | null }[] };
};

// Each level was rated in its own draw, so ratings only compare within a level.
const LEVELS = ["Advanced", "Intermediate", "Beginner"] as const;
const LEVEL_DB = { Advanced: "pro", Intermediate: "medium", Beginner: "beginner" } as const;

// A player has ONE rating (not one per division), so the board splits men and women;
// Mixed and Open tabs would only repeat them. Old ?d=XD / ?d=OD links open Men's.
const GENDER_TABS = [{ d: "MD", label: "Men" }, { d: "WD", label: "Women" }] as const;

async function RatingBoard({ searchParams }: PageProps<"/leaderboard">) {
  const sp = await searchParams;
  const d: "MD" | "WD" = sp.d === "WD" || sp.g === "F" ? "WD" : "MD";
  const supabase0 = await createClient();
  let lv = LEVELS.find((x) => x === sp.l);
  if (!lv) {
    // no level chosen: open on the highest level that has rated players here (women have no Advanced yet)
    let lq = supabase0.from("current_ratings").select("entry_category, players!player_ratings_player_id_fkey!inner(gender, merged_into, removed_at)")
      .is("players.merged_into", null).is("players.removed_at", null).limit(2000);
    if (d === "MD") lq = lq.eq("players.gender", "M");
    if (d === "WD") lq = lq.eq("players.gender", "F");
    const { data: present } = await lq;
    const have = new Set(((present ?? []) as { entry_category: string | null }[]).map((x) => x.entry_category));
    lv = LEVELS.find((x) => have.has(x)) ?? "Advanced";
  }
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const supabase = supabase0;

  let query = supabase.from("current_ratings")
    .select("player_id, rating, sd, n_matches, main_partner, players!player_ratings_player_id_fkey!inner(full_name, gender, city, merged_into, removed_at, player_levels(division, level))")
    .is("players.merged_into", null).is("players.removed_at", null)
    .eq("entry_category", lv)
    .order("rating", { ascending: false }).limit(300);
  if (d === "MD") query = query.eq("players.gender", "M");
  if (d === "WD") query = query.eq("players.gender", "F");
  if (q) query = query.ilike("players.full_name", `%${q}%`);

  const [{ data }, { data: run }, { data: results }] = await Promise.all([
    query,
    supabase.from("rating_runs").select("finished_at, components, n_matches").eq("status", "done").eq("published", true)
      .order("id", { ascending: false }).limit(1).maybeSingle(),
    supabase.rpc("player_results_by_level", { p_level: LEVEL_DB[lv] }),
  ]);
  const rows = (data ?? []) as unknown as Row[];
  const record = new Map(resultTableFromTotals((results ?? []) as ResultTotals[]).map((r) => [r.id, r]));
  const nameOf = new Map(rows.map((r) => [r.player_id, r.players.full_name]));
  // shared ranks: identical ratings (usually fixed partners) share a place
  const r2 = (x: number) => Math.round(Number(x) * 100);
  const rankOf = (r: Row) => 1 + rows.filter((x) => r2(x.rating) > r2(r.rating)).length;
  const tied = (r: Row) => rows.filter((x) => r2(x.rating) === r2(r.rating)).length > 1;
  const lo = Math.min(...rows.map((r) => Number(r.rating) - Number(r.sd)), 10);
  const hi = Math.max(...rows.map((r) => Number(r.rating) + Number(r.sd)), 1);
  const allProvisional = rows.length > 0 && rows.every((r) => Number(r.sd) > SEEDABLE_SD);
  const board: BoardRow[] = rows.map((r) => {
    const rec = record.get(r.player_id);
    return {
      id: r.player_id, name: r.players.full_name, rating: Number(r.rating), sd: Number(r.sd), matches: r.n_matches,
      rank: rankOf(r), tied: tied(r), provisional: !allProvisional && Number(r.sd) > SEEDABLE_SD,
      partner: r.main_partner ? nameOf.get(r.main_partner) ?? null : null,
      won: rec?.won ?? null, lost: rec?.lost ?? null, winPct: rec?.winPct ?? null,
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Leaderboard" sub={run ? (q
        ? `Updated ${fmtDate(run.finished_at)}`
        : `${plural(board.length, "player")} rated ${lv} · ${plural(run.n_matches ?? 0, "rated match", "rated matches")} · updated ${fmtDate(run.finished_at)}`) : undefined} />

<<<<<<< HEAD
      <div className="space-y-4">
        <SportTabs sport="padel" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <FilterChips label="Players" items={GENDER_TABS.map((x) => ({
              key: x.d, text: x.label, active: d === x.d, href: `/leaderboard?d=${x.d}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))} />
            <span className="hidden h-5 w-px bg-line sm:block" aria-hidden />
            <FilterChips label="Level" items={LEVELS.map((x) => ({
              key: x, text: x, active: lv === x, href: `/leaderboard?d=${d}&l=${x}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))} />
          </div>
          <form className="w-full sm:w-64" action="/leaderboard">
            <input type="hidden" name="d" value={d} />
            <input type="hidden" name="l" value={lv} />
            <input name="q" defaultValue={q} placeholder="Search players" className={cx(inputCls, "h-9 min-h-0 rounded-full py-0 text-sm")} aria-label="Search players" />
          </form>
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
          {allProvisional && <Pill tone="warn">Early days</Pill>}
          <span>Ranked within {lv} only{allProvisional ? "; ranges narrow as more matches are played" : ""}.</span>
=======
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SportTabs sport="padel" />
          <form className="w-full sm:w-60" action="/leaderboard">
            <input type="hidden" name="d" value={d} />
            <input type="hidden" name="l" value={lv} />
            <input name="q" defaultValue={q} placeholder="Search players" className={cx(inputCls, "min-h-10")} aria-label="Search players" />
          </form>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Players" items={GENDER_TABS.map((x) => ({
            key: x.d, text: x.label, active: d === x.d, href: `/leaderboard?d=${x.d}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))} />
          <Segmented label="Level" items={LEVELS.map((x) => ({
            key: x, text: x, active: lv === x, href: `/leaderboard?d=${d}&l=${x}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))} />
        </div>
        <p className="text-xs text-ink-3">
          Ranked within {lv} only. Levels are rated separately, so ratings don&apos;t compare across them.
          {allProvisional && <> <Pill tone="warn">Early days</Pill> Ranges are wide until more matches are played.</>}
>>>>>>> 3e3bfabeba71a4356a29e0989733a0f2128b2203
        </p>
      </div>

      {!q && board.length >= 3 && <RatingPodium rows={board.slice(0, 3)} />}

      {board.length ? (board.length > 3 || q) && (
        <Card className="divide-y divide-line overflow-hidden">
          {(q ? board : board.slice(3)).map((r, i) => <RatingLine key={r.id} r={r} lo={lo} hi={hi} i={i} />)}
        </Card>
      ) : <Empty title={q ? `No rated players match “${q}”` : `No rated ${lv} players yet`}>Players appear here after their first rated tournament.</Empty>}
    </div>
  );
}

// ── rating board pieces ─────────────────────────────────────────────────────
type BoardRow = {
  id: string; name: string; rating: number; sd: number; matches: number; rank: number; tied: boolean; provisional: boolean;
  partner: string | null; won: number | null; lost: number | null; winPct: number | null;
};
const rankLabel = (r: BoardRow) => `${r.tied ? "=" : ""}${r.rank}`;
const recordLabel = (r: BoardRow) => (r.won == null ? plural(r.matches, "match", "matches") : `${r.won}–${r.lost} · ${r.winPct}% won`);

<<<<<<< HEAD
=======
/** A compact segmented switch: the small sibling of SportTabs. */
function Segmented({ label, items }: { label: string; items: { key: string; text: string; active: boolean; href: string }[] }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-surface p-0.5" role="tablist" aria-label={label}>
      {items.map((x) => (
        <Link key={x.key} href={x.href} role="tab" aria-selected={x.active}
          className={cx("inline-flex min-h-8 items-center rounded-md px-3 text-[13px] font-semibold transition",
            x.active ? "bg-ink text-bg" : "text-ink-2 hover:text-ink")}>
          {x.text}
        </Link>
      ))}
    </div>
  );
}

>>>>>>> 3e3bfabeba71a4356a29e0989733a0f2128b2203
function RatingPodium({ rows }: { rows: BoardRow[] }) {
  const order = [rows[1]!, rows[0]!, rows[2]!];   // the leader stands in the middle
  const entrance = [0, 2, 1];                      // ...and arrives last
  return (
    <div className="grid grid-cols-3 items-end gap-2 md:gap-4">
      {order.map((r, i) => {
        const first = i === 1;
        return (
          <Link key={r.id} href={`/players/${r.id}`} title={`Likely ${ratingRange(r.rating, r.sd)}`}
            style={{ "--i": entrance[i] } as React.CSSProperties}
            className={cx("rise relative flex flex-col items-center overflow-hidden rounded-2xl border bg-surface px-2 text-center transition hover:-translate-y-0.5 hover:border-brand/60",
              first ? "border-brand/60 bg-brand-soft/40 py-6 md:py-8" : "border-line py-4 md:py-5")}>
            <span className={cx("score mb-2 grid h-8 w-8 place-items-center rounded-full text-sm font-bold",
              first ? "bg-brand text-brand-ink" : "bg-surface-2 text-ink-2")}>{rankLabel(r)}</span>
            <Avatar name={r.name} size={first ? 68 : 50} />
            <span className="mt-2 line-clamp-2 text-sm font-semibold md:text-base">{r.name}</span>
            <span className={cx("score mt-1 font-bold leading-none", first ? "text-4xl text-brand md:text-5xl" : "text-3xl md:text-4xl")}><CountUp value={r.rating} /></span>
            <span className="mt-1.5 text-[11px] text-ink-2">{recordLabel(r)}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** One player: rank, name and record, a bar showing where the likely range sits in this level, the rating. */
function RatingLine({ r, lo, hi, i }: { r: BoardRow; lo: number; hi: number; i: number }) {
  const span = Math.max(0.01, hi - lo);
  const pos = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / span) * 100))}%`;
  return (
    <Link href={`/players/${r.id}`} style={{ "--i": Math.min(i, 10) + 3 } as React.CSSProperties}
      className="rise grid grid-cols-[2.5rem_2.25rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2 md:grid-cols-[2.5rem_2.25rem_minmax(0,1fr)_minmax(0,11rem)_auto]">
      <span className="score text-right text-xl font-bold text-ink-3">{rankLabel(r)}</span>
      <Avatar name={r.name} size={36} />
      <span className="min-w-0">
        <span className="block truncate font-semibold">{r.name}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
          <span>{recordLabel(r)}</span>
          {r.partner && <span className="hidden truncate sm:inline">· with {r.partner}</span>}
          {r.provisional && <Pill tone="warn">Provisional</Pill>}
        </span>
      </span>
      <span className="relative hidden h-2 rounded-full bg-surface-2 md:block" aria-hidden>
        <span className="grow absolute inset-y-0 rounded-full bg-brand/30" style={{ left: pos(r.rating - r.sd), width: `calc(${pos(r.rating + r.sd)} - ${pos(r.rating - r.sd)})` }} />
        <span className="fade absolute -top-1 h-4 w-1 -translate-x-1/2 rounded bg-brand" style={{ left: pos(r.rating) }} />
      </span>
      <span className="text-right">
        <span className="score block text-2xl font-bold leading-none">{fmtRating(r.rating)}</span>
        <span className="score block text-[12px] text-ink-3">{ratingRange(r.rating, r.sd)}</span>
      </span>
    </Link>
  );
}

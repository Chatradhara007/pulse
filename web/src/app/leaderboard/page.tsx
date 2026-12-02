import Link from "next/link";
import { Avatar, Card, cx, Empty, inputCls, LevelBadge, Notice, PageHeader, Pill } from "@/components/ui";
import { RATINGS_PUBLIC } from "@/lib/flags";
import {
  DIVISION_LABEL, type Division, DIVISIONS, fmtDate, fmtRating, type Level, plural, ratingRange, SEEDABLE_SD,
} from "@/lib/format";
import { RESULT_SELECT, type ResultMatch, type ResultRow, resultTable } from "@/lib/results";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Leaderboard" };

export default async function LeaderboardPage(props: PageProps<"/leaderboard">) {
  return RATINGS_PUBLIC ? <RatingBoard {...props} /> : <ResultsBoard {...props} />;
}

// ── while ratings are hidden: ranked by results ─────────────────────────────
const GROUPS = [
  { key: "M", label: "Men" },
  { key: "F", label: "Women" },
  { key: "all", label: "All players" },
] as const;

async function ResultsBoard({ searchParams }: PageProps<"/leaderboard">) {
  const sp = await searchParams;
  // old links used ?d=MD / ?d=WD
  const raw = sp.g ?? (sp.d === "WD" ? "F" : sp.d === "MD" ? "M" : undefined);
  const g = GROUPS.find((x) => x.key === raw)?.key ?? "M";
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  const supabase = await createClient();
  const { data } = await supabase.from("matches").select(RESULT_SELECT)
    .eq("status", "final").eq("tournaments.sport", "padel").eq("tournaments.is_test", false).limit(5000);
  const table = resultTable((data ?? []) as unknown as ResultMatch[]);
  const ranked = table.filter((r) => g === "all" || r.gender === g);
  const shown = q ? ranked.filter((r) => r.name.toLowerCase().includes(q)) : ranked;
  const rankOf = new Map(ranked.map((r, i) => [r.id, i + 1]));
  const matches = data?.length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Leaderboard" sub={matches ? `Ranked by matches won across ${plural(matches, "padel match", "padel matches")}` : undefined} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Players">
          {GROUPS.map((x) => (
            <Link key={x.key} href={`/leaderboard?g=${x.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`} role="tab" aria-selected={g === x.key}
              className={cx("inline-flex min-h-9 items-center rounded-lg px-4 text-sm font-semibold transition",
                g === x.key ? "bg-ink text-bg" : "text-ink-2 hover:text-ink")}>
              {x.label}
            </Link>
          ))}
        </div>
        <form className="min-w-56 flex-1" action="/leaderboard">
          <input type="hidden" name="g" value={g} />
          <input name="q" defaultValue={q} placeholder="Search players" className={inputCls} aria-label="Search players" />
        </form>
      </div>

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
      ) : <Empty title={q ? `No players match “${q}”` : "No results yet"}>{q ? undefined : "Players appear here after their first finished match."}</Empty>}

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
        <Link key={r.id} href={`/players/${r.id}`}
          className={cx("flex flex-col items-center rounded-2xl border bg-surface px-2 text-center transition hover:border-brand/60",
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
  player_id: string; rating: number; sd: number; n_matches: number;
  players: { full_name: string; gender: "M" | "F"; city: string; player_levels: { division: Division; level: Level | null }[] };
};

async function RatingBoard({ searchParams }: PageProps<"/leaderboard">) {
  const sp = await searchParams;
  const d = (DIVISIONS.includes(sp.d as Division) ? sp.d : "MD") as Division;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const supabase = await createClient();

  let query = supabase.from("current_ratings")
    .select("player_id, rating, sd, n_matches, players!player_ratings_player_id_fkey!inner(full_name, gender, city, merged_into, removed_at, player_levels(division, level))")
    .is("players.merged_into", null).is("players.removed_at", null)
    .order("rating", { ascending: false }).limit(300);
  if (d === "MD") query = query.eq("players.gender", "M");
  if (d === "WD") query = query.eq("players.gender", "F");
  if (q) query = query.ilike("players.full_name", `%${q}%`);

  const [{ data }, { data: run }] = await Promise.all([
    query,
    supabase.from("rating_runs").select("finished_at, components, n_matches").eq("status", "done").eq("published", true)
      .order("id", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const rows = (data ?? []) as unknown as Row[];

  return (
    <div className="space-y-6">
      <PageHeader title="Leaderboard" sub={run ? `Updated ${fmtDate(run.finished_at)} · ${plural(run.n_matches ?? 0, "rated match", "rated matches")}` : undefined} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Division">
          {DIVISIONS.map((x) => (
            <Link key={x} href={`/leaderboard?d=${x}${q ? `&q=${encodeURIComponent(q)}` : ""}`} role="tab" aria-selected={d === x}
              className={cx("inline-flex min-h-9 items-center rounded-lg px-4 text-sm font-semibold transition",
                d === x ? "bg-ink text-bg" : "text-ink-2 hover:text-ink")}>
              {DIVISION_LABEL[x]}
            </Link>
          ))}
        </div>
        <form className="min-w-56 flex-1" action="/leaderboard">
          <input type="hidden" name="d" value={d} />
          <input name="q" defaultValue={q} placeholder="Search players" className={inputCls} aria-label="Search players" />
        </form>
      </div>

      {d === "XD" && run && (run.components ?? 1) > 1 && (
        <Notice tone="warn" title="Not one scale yet">
          Too few mixed matches link the men&apos;s and women&apos;s results, so this list can&apos;t compare men and women fairly yet.
        </Notice>
      )}

      {rows.length ? (
        <Card className="divide-y divide-line">
          {rows.map((r, i) => {
            const lvl = r.players.player_levels?.find((l) => l.division === d)?.level ?? null;
            const provisional = Number(r.sd) > SEEDABLE_SD;
            return (
              <Link key={r.player_id} href={`/players/${r.player_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                <span className={cx("score w-8 text-right text-xl font-bold", i < 3 && !q ? "text-brand" : "text-ink-3")}>{q ? "" : i + 1}</span>
                <Avatar name={r.players.full_name} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{r.players.full_name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                    <LevelBadge level={lvl} />
                    {provisional && <Pill tone="warn">Provisional</Pill>}
                    <span>{plural(r.n_matches, "match", "matches")}</span>
                  </span>
                </span>
                <span className="text-right">
                  <span className="score block text-2xl font-bold leading-none">{fmtRating(r.rating)}</span>
                  <span className="score block text-[13px] text-ink-3">{ratingRange(r.rating, r.sd)}</span>
                </span>
              </Link>
            );
          })}
        </Card>
      ) : <Empty title={q ? `No rated players match “${q}”` : "No ratings yet"}>Players appear here after their first rated tournament.</Empty>}
    </div>
  );
}

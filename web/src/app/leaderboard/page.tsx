import Link from "next/link";
import { Avatar, Card, cx, Empty, inputCls, LevelBadge, Notice, PageHeader, Pill } from "@/components/ui";
import { DIVISION_LABEL, type Division, DIVISIONS, fmtDate, fmtRating, type Level, ratingRange, SEEDABLE_SD } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Leaderboard" };

type Row = {
  player_id: string; rating: number; sd: number; n_matches: number;
  players: { full_name: string; gender: "M" | "F"; city: string; player_levels: { division: Division; level: Level | null }[] };
};

export default async function LeaderboardPage({ searchParams }: PageProps<"/leaderboard">) {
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
    <div className="space-y-5">
      <PageHeader title="Leaderboard"
        sub={run ? `Updated ${fmtDate(run.finished_at)} from ${run.n_matches} rated matches` : "Ratings appear after the first rated tournament."} />

      <div className="flex gap-2" role="tablist">
        {DIVISIONS.map((x) => (
          <Link key={x} href={`/leaderboard?d=${x}${q ? `&q=${encodeURIComponent(q)}` : ""}`} role="tab" aria-selected={d === x}
            className={cx("inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold",
              d === x ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:text-ink")}>
            {DIVISION_LABEL[x]}
          </Link>
        ))}
      </div>

      <form className="flex gap-2" action="/leaderboard">
        <input type="hidden" name="d" value={d} />
        <input name="q" defaultValue={q} placeholder="Search players" className={inputCls} aria-label="Search players" />
      </form>

      {d === "XD" && run && (run.components ?? 1) > 1 && (
        <Notice tone="warn" title="Not one scale yet">
          Men&apos;s and women&apos;s results aren&apos;t linked by enough mixed matches yet, so this combined list isn&apos;t a fair
          comparison between men and women. It becomes one once more mixed events are played.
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
                    <span>{r.n_matches} matches</span>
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

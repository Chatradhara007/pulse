import { notFound, redirect } from "next/navigation";
import { MatchCard } from "@/components/match-card";
import { RatingChart } from "@/components/rating-chart";
import { Avatar, Card, Empty, LevelBadge, Notice, Pill, Section } from "@/components/ui";
import { DIVISION_LABEL, type Division, fmtRating, type Level, ratingRange, SEEDABLE_SD } from "@/lib/format";
import { MATCH_SELECT, type MatchRow, winner } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata({ params }: PageProps<"/players/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("players").select("full_name").eq("id", id).maybeSingle();
  return { title: data?.full_name ?? "Player" };
}

export default async function PlayerPage({ params }: PageProps<"/players/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: p } = await supabase.from("players")
    .select("id, full_name, city, gender, aliases, merged_into, removed_at, created_at").eq("id", id).maybeSingle();
  if (!p) notFound();
  if (p.merged_into) redirect(`/players/${p.merged_into}`);

  const { data: run } = await supabase.from("current_run_id").select("run_id").maybeSingle();
  const [rating, levels, history, matches] = await Promise.all([
    supabase.from("current_ratings").select("rating, sd, n_matches, n_partners").eq("player_id", id).maybeSingle(),
    supabase.from("player_levels").select("division, level, floor").eq("player_id", id),
    run?.run_id
      ? supabase.from("rating_history").select("day, rating").eq("run_id", run.run_id).eq("player_id", id).order("day")
      : Promise.resolve({ data: [] as { day: string; rating: number }[] }),
    supabase.from("matches").select(MATCH_SELECT)
      .or(`a1.eq.${id},a2.eq.${id},b1.eq.${id},b2.eq.${id}`)
      .in("status", ["final", "live"]).order("played_on", { ascending: false }).limit(200),
  ]);

  const r = rating.data;
  const ms = (matches.data ?? []) as unknown as MatchRow[];
  const finals = ms.filter((m) => m.status === "final");
  const wins = finals.filter((m) => {
    const w = winner(m);
    const onA = m.a1p.id === id || m.a2p.id === id;
    return (w === "a" && onA) || (w === "b" && !onA);
  }).length;
  const partners = new Set(ms.map((m) => (m.a1p.id === id ? m.a2p.id : m.a2p.id === id ? m.a1p.id : m.b1p.id === id ? m.b2p.id : m.b1p.id)));
  const tournaments = new Set(ms.map((m) => m.tournament_id));
  const provisional = r && Number(r.sd) > SEEDABLE_SD;

  const stats = [
    ["Matches", finals.length],
    ["Won", finals.length ? `${Math.round((wins / finals.length) * 100)}%` : "–"],
    ["Partners", partners.size],
    ["Events", tournaments.size],
  ] as const;

  return (
    <div className="space-y-7">
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <Avatar name={p.full_name} size={72} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-extrabold tracking-tight">{p.full_name}</h1>
            <p className="text-sm text-ink-2">{p.city} · {p.gender === "M" ? "Men's" : "Women's"} player</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(levels.data ?? []).map((l) => (
                <LevelBadge key={l.division} level={l.level as Level | null} prefix={DIVISION_LABEL[l.division as Division]} />
              ))}
            </div>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">PULSE rating</p>
            <p className="text-5xl font-black leading-none tabular">{fmtRating(r?.rating)}</p>
            <p className="mt-1 text-sm text-ink-2">{r ? `likely ${ratingRange(r.rating, r.sd)}` : "Unrated: no rated matches yet"}</p>
            {provisional && <Pill tone="warn" className="mt-1">Provisional</Pill>}
          </div>
        </div>
        <div className="grid grid-cols-4 border-t border-line">
          {stats.map(([k, v]) => (
            <div key={k} className="px-2 py-3 text-center">
              <p className="text-lg font-black tabular">{v}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{k}</p>
            </div>
          ))}
        </div>
      </Card>

      {provisional && (
        <Notice tone="warn">
          This rating rests on only {r!.n_matches} rated matches, so treat the range, not the exact number, as the answer.
        </Notice>
      )}

      {(history.data?.length ?? 0) > 0 && (
        <Section title="Rating over time">
          <Card className="p-4">
            <RatingChart points={(history.data ?? []).map((h) => ({ day: h.day, rating: Number(h.rating) }))} />
          </Card>
        </Section>
      )}

      <Section title="Match history">
        {ms.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {ms.map((m) => <MatchCard key={m.id} m={m} showTournament highlight={id} />)}
          </div>
        ) : <Empty title="No matches yet">Matches show here once a host enters results.</Empty>}
      </Section>

      {p.aliases?.length > 0 && <p className="text-xs text-ink-3">Also recorded as: {p.aliases.join(", ")}</p>}
    </div>
  );
}

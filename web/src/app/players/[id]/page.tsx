import { notFound, redirect } from "next/navigation";
import { MatchCard } from "@/components/match-card";
import { PlayerAnalytics } from "@/components/player-analytics";
import { Avatar, Card, CourtGraphic, Empty, LevelBadge, Section } from "@/components/ui";
import { DIVISION_LABEL, type Division, type Level } from "@/lib/format";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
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

  const [levels, matches] = await Promise.all([
    supabase.from("player_levels").select("division, level, floor").eq("player_id", id),
    supabase.from("matches").select(MATCH_SELECT)
      .or(`a1.eq.${id},a2.eq.${id},b1.eq.${id},b2.eq.${id}`)
      .in("status", ["final", "live"]).order("played_on", { ascending: false }).limit(200),
  ]);

  const ms = (matches.data ?? []) as unknown as MatchRow[];

  return (
    <div className="space-y-7">
      <Card className="relative overflow-hidden">
        <CourtGraphic className="pointer-events-none absolute -right-4 -bottom-24 h-64 text-brand opacity-[0.1]" />
        <div className="relative flex flex-col gap-4 p-5 sm:flex-row sm:items-center md:p-7">
          <Avatar name={p.full_name} size={80} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[28px] font-bold tracking-tight md:text-[36px]">{p.full_name}</h1>
            <p className="text-sm text-ink-2">{p.city} · {p.gender === "M" ? "Men's" : "Women's"} player</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(levels.data ?? []).map((l) => (
                <LevelBadge key={l.division} level={l.level as Level | null} prefix={DIVISION_LABEL[l.division as Division]} />
              ))}
            </div>
          </div>
        </div>
      </Card>

      <PlayerAnalytics supabase={supabase} playerId={id} />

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

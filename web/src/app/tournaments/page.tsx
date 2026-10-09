import Link from "next/link";
import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import { ButtonLink, cx, Empty, PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Tournaments" };

const TABS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "live", label: "Live" },
  { key: "past", label: "Past" },
] as const;

export default async function TournamentsPage({ searchParams }: PageProps<"/tournaments">) {
  const sp = await searchParams;
  const me = await getWhoami();
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "upcoming";
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  let q = supabase.from("tournaments").select(TOURNAMENT_SELECT);
  if (tab === "upcoming") q = q.in("status", ["open", "closed"]).gte("ends_on", today).order("starts_on");
  if (tab === "live") q = q.eq("status", "live").order("starts_on");
  if (tab === "past") q = q.in("status", ["completed", "submitted"]).order("starts_on", { ascending: false });
  const { data } = await q.limit(100);
  const rows = (data ?? []) as TournamentRow[];

  return (
    <div className="space-y-5">
      <PageHeader title="Tournaments" sub="Every event run on PULSE: upcoming, live and past."
        action={me.is_host ? <ButtonLink href="/host/new">+ New tournament</ButtonLink> : undefined} />
      <div className="flex gap-2" role="tablist">
        {TABS.map((t) => (
          <Link key={t.key} href={`/tournaments?tab=${t.key}`} role="tab" aria-selected={tab === t.key}
            className={cx("rounded-full px-4 py-2 text-sm font-semibold",
              tab === t.key ? "bg-brand text-brand-ink" : "border border-line bg-surface text-ink-2")}>
            {t.label}
          </Link>
        ))}
      </div>
      {rows.length ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{rows.map((t) => <TournamentCard key={t.id} t={t} />)}</div>
      ) : (
        <Empty title={tab === "live" ? "Nothing live right now" : tab === "past" ? "No past tournaments yet" : "No upcoming tournaments yet"}>
          {tab === "upcoming" ? "Hosts publish events here when registration opens." : undefined}
        </Empty>
      )}
    </div>
  );
}

import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import { Empty, FilterChips, LinkTabs, PageHeader } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { cachedPublic } from "@/lib/public-cache";
import { asSport, SPORT_LABEL, SPORTS } from "@/lib/sports";

export const metadata = { title: "Tournaments" };

const TABS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "live", label: "Live" },
  { key: "past", label: "Past" },
] as const;

type Sb = Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createPublicClient>;

async function listTournaments(supabase: Sb, tab: string, sport: ReturnType<typeof asSport>, today: string) {
  let q = supabase.from("tournaments").select(TOURNAMENT_SELECT).eq("is_test", false);
  if (sport) q = q.eq("sport", sport);
  if (tab === "upcoming") q = q.in("status", ["open", "closed"]).gte("ends_on", today).order("starts_on");
  if (tab === "live") q = q.eq("status", "live").order("starts_on");
  if (tab === "past") q = q.in("status", ["completed", "submitted"]).order("starts_on", { ascending: false });
  const { data, error } = await q.limit(100);
  if (error) throw error;
  return (data ?? []) as TournamentRow[];
}

export default async function TournamentsPage({ searchParams }: PageProps<"/tournaments">) {
  const today = new Date().toISOString().slice(0, 10);
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "upcoming";
  const sport = asSport(sp.sport);
  // the list is the same for everyone: shared and cached for 30 s
  const rows = await cachedPublic(["tournaments", tab, sport, today], 30, (sb) => listTournaments(sb, tab, sport, today))
    .catch(async () => listTournaments(await createClient(), tab, sport, today));

  return (
    <div className="space-y-5">
      <PageHeader title="Tournaments" />
      <div className="space-y-4">
        <LinkTabs label="When" items={TABS.map((t) => ({
          key: t.key, active: tab === t.key, href: `/tournaments?tab=${t.key}${sport ? `&sport=${sport}` : ""}`,
          text: <>{t.key === "live" && <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-live" aria-hidden />}{t.label}</>,
        }))} />
        <FilterChips label="Sport" items={[{ key: "all", text: "All sports", active: !sport, href: `/tournaments?tab=${tab}` },
          ...SPORTS.map((k) => ({ key: k, text: SPORT_LABEL[k], active: sport === k, href: `/tournaments?tab=${tab}&sport=${k}` }))]} />
      </div>
      {rows.length ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{rows.map((t, i) => <TournamentCard key={t.id} t={t} showSport={!sport} index={i} />)}</div>
      ) : (
        <Empty title={`${tab === "live" ? "Nothing live right now" : tab === "past" ? "No past tournaments yet" : "No upcoming tournaments yet"}${sport ? ` for ${SPORT_LABEL[sport]}` : ""}`}>
          {tab === "upcoming" ? "Hosts publish events here when registration opens." : undefined}
        </Empty>
      )}
    </div>
  );
}

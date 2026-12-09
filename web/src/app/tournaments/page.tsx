import Link from "next/link";
import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import { ButtonLink, cx, Empty, PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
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
  const [sp, me] = await Promise.all([searchParams, getWhoami()]);
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "upcoming";
  const sport = asSport(sp.sport);
  // the list is the same for everyone: shared and cached for 30 s
  const rows = await cachedPublic(["tournaments", tab, sport, today], 30, (sb) => listTournaments(sb, tab, sport, today))
    .catch(async () => listTournaments(await createClient(), tab, sport, today));

  return (
    <div className="space-y-5">
      <PageHeader title="Tournaments"
        action={me.is_host ? <ButtonLink href="/host/new">+ New tournament</ButtonLink> : undefined} />
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Sport">
          {([[null, "All sports"], ...SPORTS.map((k) => [k, SPORT_LABEL[k]] as const)] as const).map(([k, label]) => (
            <Link key={label} href={`/tournaments?tab=${tab}${k ? `&sport=${k}` : ""}`} role="tab" aria-selected={sport === k}
              className={cx("inline-flex min-h-9 items-center rounded-lg px-4 text-sm font-semibold transition",
                sport === k ? "bg-ink text-bg" : "text-ink-2 hover:text-ink")}>
              {label}
            </Link>
          ))}
        </div>
        <div className="inline-flex rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="When">
          {TABS.map((t) => (
            <Link key={t.key} href={`/tournaments?tab=${t.key}${sport ? `&sport=${sport}` : ""}`} role="tab" aria-selected={tab === t.key}
              className={cx("inline-flex min-h-9 items-center gap-1.5 rounded-lg px-4 text-sm font-semibold transition",
                tab === t.key ? "bg-ink text-bg" : "text-ink-2 hover:text-ink")}>
              {t.key === "live" && <span className="live-dot inline-block h-1.5 w-1.5 rounded-full bg-live" aria-hidden />}
              {t.label}
            </Link>
          ))}
        </div>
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

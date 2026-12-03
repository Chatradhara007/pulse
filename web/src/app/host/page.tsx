import Link from "next/link";
import type { MyHostPlan } from "@/components/create-confirm";
import { NotAllowed } from "@/components/not-allowed";
import { TOURNAMENT_SELECT, TournamentCard, type TournamentRow } from "@/components/tournament-card";
import { ButtonLink, Empty, LiveBadge, PageHeader, Section } from "@/components/ui";
import { getUserId, getWhoami } from "@/lib/auth";
import { fmtDateRange, plural } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { HostPlanCard } from "./plan-card";

export const metadata = { title: "Host" };

export default async function HostHome() {
  const me = await getWhoami();
  if (!me.is_host) return <NotAllowed role="host" signedIn={me.signed_in} />;
  const supabase = await createClient();
  const userId = await getUserId();
  const [{ data }, { data: plan }] = await Promise.all([
    supabase.from("tournaments")
      .select(TOURNAMENT_SELECT)
      .eq("host_user", userId ?? "").order("starts_on", { ascending: false }),
    supabase.rpc("my_host_plan"),
  ]);
  const all = (data ?? []) as TournamentRow[];
  const rows = all.filter((t) => !t.is_test);
  const tests = all.filter((t) => t.is_test);
  const live = rows.filter((t) => t.status === "live");
  const active = rows.filter((t) => !["completed", "submitted", "cancelled", "live"].includes(t.status));
  const done = rows.filter((t) => ["completed", "submitted", "cancelled"].includes(t.status));

  // progress for live events (one small query)
  const { data: lm } = live.length
    ? await supabase.from("matches").select("tournament_id, status").in("tournament_id", live.map((t) => t.id)).neq("status", "voided")
    : { data: [] as { tournament_id: string; status: string }[] };
  const prog = (id: string) => {
    const ms = (lm ?? []).filter((m) => m.tournament_id === id);
    return { total: ms.length, done: ms.filter((m) => m.status === "final").length, live: ms.filter((m) => m.status === "live").length };
  };

  return (
    <div className="space-y-8">
      <PageHeader title="Tournaments" sub="Everything you run, from first draft to rated results."
        action={<ButtonLink href="/host/new">+ New tournament</ButtonLink>} />
      <HostPlanCard p={plan as unknown as MyHostPlan | null} />

      {live.map((t) => {
        const p = prog(t.id);
        const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
        return (
          <Link key={t.id} href={`/host/t/${t.id}`}
            className="flex flex-wrap items-center gap-6 rounded-3xl border border-live/30 bg-surface p-5 transition hover:border-live/60 md:p-6">
            <div className="min-w-0 flex-[1_1_320px] space-y-2.5">
              <LiveBadge />
              <p className="text-2xl font-bold md:text-[26px]">{t.name}</p>
              <p className="text-[15px] text-ink-2">{fmtDateRange(t.starts_on, t.ends_on)} · {t.venue || "Hyderabad"} · {plural(t.tournament_categories?.length ?? 0, "category", "categories")}</p>
              {p.total ? (
                <div className="flex items-center gap-3">
                  <span className="h-1.5 max-w-sm flex-1 overflow-hidden rounded-full bg-line"><span className="block h-full bg-brand" style={{ width: `${pct}%` }} /></span>
                  <span className="score text-base text-ink-2">{p.done} of {p.total} matches</span>
                </div>
              ) : (
                <p className="text-sm font-semibold text-warn">Live, but no matches yet. Publish the draw or start the first match day.</p>
              )}
            </div>
            {p.total > 0 && <div className="grid flex-[1_1_300px] grid-cols-3 gap-3">
              <span className="rounded-xl bg-surface-2 p-3.5"><span className="score block text-[32px] font-bold leading-none text-live">{p.live}</span><span className="text-[13px] text-ink-2">courts live</span></span>
              <span className="rounded-xl bg-surface-2 p-3.5"><span className="score block text-[32px] font-bold leading-none">{p.total - p.done}</span><span className="text-[13px] text-ink-2">matches left</span></span>
              <span className="rounded-xl bg-surface-2 p-3.5"><span className="score block text-[32px] font-bold leading-none">{pct}%</span><span className="text-[13px] text-ink-2">complete</span></span>
            </div>}
          </Link>
        );
      })}

      <Section title="Upcoming & drafts">
        {active.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {active.map((t) => <ManageLink key={t.id} t={t} />)}
          </div>
        ) : !live.length ? (
          <Empty title="No tournaments yet" action={<ButtonLink href="/host/new">Create a tournament</ButtonLink>}>
            Set up categories and courts, open registration, and players can sign up straight away.
          </Empty>
        ) : <p className="text-sm text-ink-2">Nothing else coming up.</p>}
      </Section>

      {done.length > 0 && (
        <Section title="Past">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{done.map((t) => <ManageLink key={t.id} t={t} />)}</div>
        </Section>
      )}

      {tests.length > 0 && (
        <details className="group rounded-2xl border border-dashed border-line p-4">
          <summary className="cursor-pointer text-sm font-semibold text-ink-2">Test events ({tests.length}) · hidden from the public</summary>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">{tests.map((t) => <ManageLink key={t.id} t={t} />)}</div>
        </details>
      )}
    </div>
  );
}

function ManageLink({ t }: { t: TournamentRow }) {
  return <TournamentCard t={t} href={`/host/t/${t.id}`} />;
}

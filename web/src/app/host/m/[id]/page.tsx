import { notFound } from "next/navigation";
import { NotAllowed } from "@/components/not-allowed";
import { ButtonLink, Empty, PageHeader } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { categoryLabel } from "@/lib/format";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { ScoringConsole } from "./console";

export const metadata = { title: "Live scoring" };

/** Hosts (their events), admins, and scorers the host added (live events). */
export default async function ScorePage({ params }: PageProps<"/host/m/[id]">) {
  const { id } = await params;
  const me = await getWhoami();
  if (!me.signed_in) return <NotAllowed role="host" signedIn={false} />;
  const supabase = await createClient();
  const { data } = await supabase.from("matches")
    .select(`${MATCH_SELECT}, a1_side, a2_side, b1_side, b2_side`).eq("id", id).maybeSingle();
  if (!data) notFound();
  const m = data as unknown as MatchRow & { a1_side: string | null; a2_side: string | null; b1_side: string | null; b2_side: string | null };
  const [{ data: t }, { data: allowed }, { data: { user } }, { data: courtRows }] = await Promise.all([
    supabase.from("tournaments").select("status, host_user").eq("id", m.tournament_id).single(),
    supabase.rpc("can_score", { p_match: id }),
    supabase.auth.getUser(),
    supabase.from("tournament_courts").select("name, sort").eq("tournament_id", m.tournament_id).order("sort").order("name"),
  ]);
  const isHost = (t?.host_user === user?.id && me.is_host) || me.is_admin;
  if (!allowed && !isHost) {
    // A scorer's access ends when their match does: say so instead of "Hosts only".
    if (m.status === "final") {
      return (
        <div className="mx-auto max-w-md pt-6">
          <Empty title="Match finished" action={<ButtonLink href="/score" variant="secondary">My matches</ButtonLink>}>
            This match is over, so your scoring access to it has ended. If the score needs correcting, ask the host.
          </Empty>
        </div>
      );
    }
    return <NotAllowed role="host" signedIn />;
  }
  const cat = m.tournament_categories;

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <PageHeader back={isHost ? { href: `/host/t/${m.tournament_id}?tab=matchday`, label: m.tournaments?.name ?? "Tournament" } : { href: "/score", label: "My matches" }}
        title="Live scoring" sub={[cat && categoryLabel(cat.division, cat.level), m.round_label, m.court].filter(Boolean).join(" · ")} />
      <ScoringConsole
        initial={m}
        locked={!allowed}
        canResult={isHost}
        players={[m.a1p, m.a2p, m.b1p, m.b2p].map((p) => ({ id: p.id, name: p.full_name }))}
        sides={{ a1: m.a1_side, a2: m.a2_side, b1: m.b1_side, b2: m.b2_side }}
        courts={(courtRows ?? []).map((c) => c.name as string)}
      />
    </div>
  );
}

import { notFound } from "next/navigation";
import { NotAllowed } from "@/components/not-allowed";
import { ButtonLink, Empty, PageHeader } from "@/components/ui";
import { getUserId, getWhoami } from "@/lib/auth";
import { categoryLabel } from "@/lib/format";
import { MATCH_SELECT, type MatchRow, sideName } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { ScoringConsole } from "./console";
import { PbConsole } from "./pb-console";
import { ReportCard } from "./report-card";

export const metadata = { title: "Live scoring" };

/** Hosts (their events), admins, and scorers the host added (live events). */
export default async function ScorePage({ params }: PageProps<"/host/m/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  // who you are and the match load together (one round trip instead of two)
  const [me, { data }] = await Promise.all([
    getWhoami(),
    supabase.from("matches").select(`${MATCH_SELECT}, a1_side, a2_side, b1_side, b2_side, pb_system, court_id`).eq("id", id).maybeSingle(),
  ]);
  if (!me.signed_in) return <NotAllowed role="host" signedIn={false} />;
  if (!data) notFound();
  const m = data as unknown as MatchRow & { a1_side: string | null; a2_side: string | null; b1_side: string | null; b2_side: string | null; pb_system: string | null; court_id: string | null };
  const [{ data: t }, { data: allowed }, userId, { data: courtRows }, { data: rubber }, { data: job }] = await Promise.all([
    supabase.from("tournaments").select("status, host_user, sport, pb_system").eq("id", m.tournament_id).single(),
    supabase.rpc("can_score", { p_match: id }),
    getUserId(),
    supabase.from("tournament_courts").select("id, name, sort, calibrated_at").eq("tournament_id", m.tournament_id).order("sort").order("name"),
    // a league match: which battle it belongs to, so the volunteer can go back for the next line-up
    supabase.from("tie_rubbers").select("tie_id").eq("match_id", id).maybeSingle(),
    supabase.from("vision_jobs").select("status, stage, error, near_team, first_point_end_s").eq("match_id", id).maybeSingle(),
  ]);
  const filmed = (courtRows ?? []).find((c) => (m.court_id ? c.id === m.court_id : c.name === m.court));
  const battle = (rubber as { tie_id: string } | null)?.tie_id ?? null;
  const isHost = (t?.host_user === userId && me.is_host) || me.is_admin;
  if (!allowed && !isHost) {
    // A scorer's access ends when their match does: say so instead of "Hosts only".
    if (m.status === "final") {
      return (
        <div className="mx-auto max-w-md pt-6">
          <Empty title="Match finished" action={battle ? <ButtonLink href={`/score/tie/${battle}`}>Back to the battle</ButtonLink> : <ButtonLink href="/score" variant="secondary">My matches</ButtonLink>}>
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
      <PageHeader back={battle ? { href: `/score/tie/${battle}`, label: "Battle" } : isHost ? { href: `/host/t/${m.tournament_id}?tab=matchday`, label: m.tournaments?.name ?? "Tournament" } : { href: "/score", label: "My matches" }}
        title="Live scoring" sub={[cat && categoryLabel(cat.division, cat.level), m.round_label, m.court].filter(Boolean).join(" · ")} />
      {battle && m.status === "final" && <ButtonLink href={`/score/tie/${battle}`} className="w-full">Match done: back to the battle for the next line-up</ButtonLink>}
      {t && t.sport !== "padel" ? (
        <PbConsole initial={m} locked={!allowed} canResult={isHost} system={(m.pb_system ?? t.pb_system) === "rally" ? "rally" : "sideout"}
          singles={cat?.division === "MS" || cat?.division === "WS" || !m.a2p}
          courts={(courtRows ?? []).map((c) => c.name as string)} />
      ) : (
      <ScoringConsole
        initial={m}
        locked={!allowed}
        canResult={isHost}
        players={[m.a1p, m.a2p, m.b1p, m.b2p].filter((p) => p !== null).map((p) => ({ id: p!.id, name: p!.full_name }))}
        sides={{ a1: m.a1_side, a2: m.a2_side, b1: m.b1_side, b2: m.b2_side }}
        courts={(courtRows ?? []).map((c) => c.name as string)}
      />
      )}
      {isHost && t?.sport === "padel" && m.status === "final" && m.a2p && m.b2p && (
        <ReportCard matchId={m.id} job={job} teams={{ A: sideName(m, "a", (n) => n.split(" ")[0]!), B: sideName(m, "b", (n) => n.split(" ")[0]!) }}
          court={filmed ? { id: filmed.id, name: filmed.name, calibrated: !!filmed.calibrated_at } : null} />
      )}
    </div>
  );
}

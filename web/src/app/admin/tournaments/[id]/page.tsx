import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, Notice, PageHeader, Pill, Section } from "@/components/ui";
import { categoryLabel, fmtDateRange, STATUS_LABEL } from "@/lib/format";
import { MATCH_SELECT, type MatchRow, sortSets } from "@/lib/queries";
import { isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ReasonButton, ScoreEditor } from "../../widgets";

export const metadata = { title: "Review tournament · Admin" };

export default async function AdminTournament({ params }: PageProps<"/admin/tournaments/[id]">) {
  if (!(await isAdmin())) return null;
  const { id } = await params;
  const supabase = await createClient();
  const { data: t } = await supabase.from("tournaments").select("id, name, venue, starts_on, ends_on, status, recognised, host_user").eq("id", id).maybeSingle();
  if (!t) notFound();
  const { data: matches } = await supabase.from("matches").select(MATCH_SELECT).eq("tournament_id", id).order("played_on").limit(500);
  const ms = (matches ?? []) as unknown as MatchRow[];
  const finals = ms.filter((m) => m.status === "final").length;

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/admin/tournaments", label: "Tournaments" }} title={t.name}
        sub={<>{fmtDateRange(t.starts_on, t.ends_on)} · {t.venue} · <Link className="text-brand" href={`/tournaments/${t.id}`}>Public page</Link></>} />

      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap gap-2">
          <Pill>{STATUS_LABEL[t.status]}</Pill>
          {t.recognised ? <Pill tone="brand">Counts toward ratings</Pill> : <Pill tone="warn">Not rated</Pill>}
          <Pill>{finals} final matches</Pill>
        </div>
        {t.status !== "submitted" && !t.recognised && (
          <Notice tone="warn">The host hasn&apos;t submitted results yet. You can recognise it once they do.</Notice>
        )}
        {t.status === "submitted" && !t.recognised && (
          <>
            <p className="text-sm text-ink-2">Check the scores below look real (no invented matches, no impossible scorelines), then decide.</p>
            <ReasonButton fn="recognise_tournament" args={{ p_tournament: t.id, p_recognised: true }} label="Recognise: count toward ratings"
              variant="primary" prompt={`Count ${t.name} toward ratings? A rating run starts straight away.`} />
          </>
        )}
        {t.recognised && (
          <ReasonButton fn="recognise_tournament" args={{ p_tournament: t.id, p_recognised: false }} label="Stop counting it"
            variant="secondary" prompt={`Remove ${t.name} from ratings? Every rating recomputes without it.`} />
        )}
      </Card>

      <Section title="Matches">
        <Card className="divide-y divide-line">
          {ms.map((m) => {
            const cat = m.tournament_categories;
            const sets = sortSets(m).map((s) => [s.games_a, s.games_b] as [number, number]);
            return (
              <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{m.a1p.full_name} & {m.a2p.full_name} <span className="text-ink-3">vs</span> {m.b1p.full_name} & {m.b2p.full_name}</p>
                  <p className="text-xs text-ink-3">{[cat && categoryLabel(cat.division, cat.level), m.round_label, m.stage].filter(Boolean).join(" · ")}</p>
                </div>
                <span className="tabular">{sets.map((s) => s.join("-")).join(", ") || "—"}</span>
                {m.status === "voided" ? <Pill tone="danger">Voided</Pill> : (
                  <>
                    <ScoreEditor matchId={m.id} sets={sets} />
                    <ReasonButton fn="void_match" args={{ p_match: m.id }} label="Void" variant="ghost"
                      prompt="Void this match? It stays in the record but stops counting toward ratings." />
                  </>
                )}
              </div>
            );
          })}
          {!ms.length && <p className="px-4 py-5 text-sm text-ink-2">No matches.</p>}
        </Card>
      </Section>
    </div>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Card, cx, PageHeader, Pill, Section } from "@/components/ui";
import { categoryLabel, fmtDateRange, STATUS_LABEL } from "@/lib/format";
import { MATCH_SELECT, type MatchRow, sideName, sortSets } from "@/lib/queries";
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
  const voided = ms.filter((m) => m.status === "voided").length;
  const unfinished = ms.filter((m) => m.status === "scheduled" || m.status === "live").length;
  // likely duplicate profiles among this event's players: one person, two ratings
  const here = new Set(ms.flatMap((m) => [m.a1p.id, m.a2p?.id, m.b1p.id, m.b2p?.id].filter(Boolean)));
  const { data: dupAll } = await supabase.rpc("admin_duplicate_candidates", { p_limit: 200 });
  const dups = (dupAll ?? []).filter((d) => here.has(d.a) || here.has(d.b));
  const checks: { ok: boolean | null; title: string; body: ReactNode }[] = [
    { ok: finals > 0 && unfinished === 0, title: `${finals} final matches${voided ? ` · ${voided} voided` : ""}`,
      body: unfinished ? `${unfinished} match${unfinished === 1 ? " is" : "es are"} not finished. Ask the host to finish or void them.` : "Every match has a result. Look through the scores below for anything that doesn't look real." },
    { ok: dups.length === 0, title: dups.length ? `${dups.length} pair${dups.length === 1 ? "" : "s"} of profiles may be the same person` : "No duplicate players found",
      body: dups.length ? (
        <span className="flex flex-col gap-1">
          {dups.slice(0, 5).map((d) => (
            <span key={`${d.a}-${d.b}`}><Link href={`/admin/players/${d.a}`} className="font-semibold text-ink hover:underline">{d.a_name}</Link> ↔ <Link href={`/admin/players/${d.b}`} className="font-semibold text-ink hover:underline">{d.b_name}</Link> · {d.why}</span>
          ))}
          <span>Merge them first so each person gets one rating.</span>
        </span>
      ) : "Each player has one profile." },
    { ok: null, title: "Most pairs played with one partner",
      body: "Partners will get similar ratings with wide ranges. Ranges narrow as players change partners in later events." },
  ];

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/admin/tournaments", label: "Tournaments" }} title={t.name}
        sub={<>{fmtDateRange(t.starts_on, t.ends_on)} · {t.venue} · <Link className="text-brand" href={`/tournaments/${t.id}`}>Public page</Link></>} />

      <div className="flex flex-wrap gap-2">
        <Pill>{STATUS_LABEL[t.status]}</Pill>
        {t.recognised ? <Pill tone="brand">Counts toward ratings</Pill> : <Pill tone="warn">Not rated</Pill>}
      </div>

      <section aria-label="Checks" className="space-y-2.5">
        {checks.map((c) => (
          <div key={c.title} className="flex gap-4 rounded-2xl border border-line bg-surface p-4">
            <span aria-label={c.ok === null ? "Note" : c.ok ? "Passed" : "Needs action"}
              className={cx("score grid h-8 w-8 shrink-0 place-items-center rounded-full text-base font-bold",
                c.ok === null ? "bg-lv-med-soft text-lv-med" : c.ok ? "bg-lv-beg-soft text-lv-beg" : "bg-warn-soft text-warn")}>
              {c.ok === null ? "i" : c.ok ? "✓" : "!"}
            </span>
            <div className="min-w-0 space-y-1">
              <p className="font-semibold">{c.title}</p>
              <div className="text-sm text-ink-2">{c.body}</div>
            </div>
          </div>
        ))}
      </section>

      <Card className="flex flex-wrap items-center gap-3 p-4 md:p-5">
        <p className="min-w-0 flex-[1_1_280px] text-sm text-ink-2">
          {t.recognised ? "These results count toward ratings. Removing them recomputes every rating without this event."
            : t.status !== "submitted" ? "The host hasn't submitted results yet. You can recognise the event once they do."
            : "Recognising starts a rating run for every player straight away. You can undo it later."}
        </p>
        {t.status === "submitted" && !t.recognised && (
          <ReasonButton fn="recognise_tournament" args={{ p_tournament: t.id, p_recognised: true }} label="Recognise results"
            variant="primary" prompt={`Count ${t.name} toward ratings? A rating run starts straight away.`} />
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
                  <p className="font-semibold">{sideName(m, "a")} <span className="text-ink-3">vs</span> {sideName(m, "b")}</p>
                  <p className="text-xs text-ink-3">{[cat && categoryLabel(cat.division, cat.level), m.round_label, m.stage].filter(Boolean).join(" · ")}</p>
                </div>
                <span className="score text-lg">{sets.map((s) => s.join("-")).join(", ") || "—"}</span>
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

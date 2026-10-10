import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveMatches } from "@/components/live-matches";
import { MatchEditor } from "@/components/match-editor";
import { ButtonLink, Card, PageHeader, Section } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { categoryLabel, fmtDate, youtubeId } from "@/lib/format";
import { MATCH_SELECT, type MatchRow } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Match" };

export default async function MatchPage({ params }: PageProps<"/matches/[id]">) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("matches").select(MATCH_SELECT).eq("id", id).maybeSingle();
  if (!data) notFound();
  const m = data as unknown as MatchRow;
  const vid = youtubeId(m.video_url);
  const cat = m.tournament_categories;

  // The event's host (or an admin) gets an edit panel right here.
  const me = await getWhoami();
  let editor: ReactNode = null;
  if (me.signed_in && (me.is_host || me.is_admin)) {
    const [{ data: t }, { data: { user } }] = await Promise.all([
      supabase.from("tournaments").select("status, host_user").eq("id", m.tournament_id).single(),
      supabase.auth.getUser(),
    ]);
    const isHost = (t?.host_user === user?.id && me.is_host) || me.is_admin;
    if (isHost && t && !["submitted", "cancelled"].includes(t.status) && m.status !== "voided") {
      const [{ data: courts }, { data: entries }, { data: group }] = await Promise.all([
        supabase.from("tournament_courts").select("name").eq("tournament_id", m.tournament_id).order("sort"),
        supabase.from("entries").select("id, entry_players(active, players(full_name))")
          .eq("category_id", m.category_id).eq("status", "confirmed").order("created_at"),
        m.draw_id && m.stage === "group" && m.group_label
          ? supabase.from("draw_entries").select("entry_id").eq("draw_id", m.draw_id).eq("group_label", m.group_label)
          : Promise.resolve({ data: null }),
      ]);
      const inGroup = group ? new Set((group as { entry_id: string }[]).map((g) => g.entry_id)) : null;
      type E = { id: string; entry_players: { active: boolean; players: { full_name: string } }[] };
      const teams = ((entries ?? []) as unknown as E[])
        .filter((e) => !inGroup || inGroup.has(e.id))
        .map((e) => ({ id: e.id, name: e.entry_players.filter((p) => p.active).map((p) => p.players.full_name).join(" & ") }));
      editor = (
        <>
          <MatchEditor matchId={m.id} status={m.status} started={m.sets.length > 0}
            court={m.court} scheduledAt={m.scheduled_at} roundLabel={m.round_label}
            entryA={m.entry_a} entryB={m.entry_b}
            courts={((courts ?? []) as { name: string }[]).map((c) => c.name)} teams={teams}
            groupNote={inGroup ? `Group ${m.group_label} match: only group ${m.group_label} teams are listed.` : null} />
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/host/m/${m.id}`}>{m.status === "scheduled" ? "Start scoring" : m.status === "live" ? "Score" : "Edit score"}</ButtonLink>
            <ButtonLink href={`/host/t/${m.tournament_id}?tab=draw`} variant="secondary">Host page</ButtonLink>
          </div>
        </>
      );
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader back={{ href: `/tournaments/${m.tournament_id}`, label: m.tournaments?.name ?? "Tournament" }}
        title={`${m.a1p.full_name.split(" ")[0]} & ${m.a2p.full_name.split(" ")[0]} vs ${m.b1p.full_name.split(" ")[0]} & ${m.b2p.full_name.split(" ")[0]}`}
        sub={[cat && categoryLabel(cat.division, cat.level), m.round_label, m.court, fmtDate(m.played_on)].filter(Boolean).join(" · ")} />

      <LiveMatches initial={[m]} scope={{ kind: "match", id }} />

      {editor}

      {m.status === "voided" && m.void_reason && <p className="text-sm text-ink-2">Voided: {m.void_reason}</p>}

      {vid && (
        <Section title="Video">
          <Card className="overflow-hidden">
            <div className="relative aspect-video">
              <iframe className="absolute inset-0 h-full w-full" src={`https://www.youtube-nocookie.com/embed/${vid}`}
                title="Match video" loading="lazy" allowFullScreen
                allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share" />
            </div>
          </Card>
          <a href={m.video_url!} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-brand">Open on YouTube ↗</a>
        </Section>
      )}

      <Section title="Players">
        <Card className="divide-y divide-line">
          {[m.a1p, m.a2p, m.b1p, m.b2p].map((p) => (
            <Link key={p.id} href={`/players/${p.id}`} className="block px-4 py-3 font-semibold hover:bg-surface-2">{p.full_name}</Link>
          ))}
        </Card>
      </Section>
    </div>
  );
}

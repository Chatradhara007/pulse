import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveMatches } from "@/components/live-matches";
import { Card, PageHeader, Section } from "@/components/ui";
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

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader back={{ href: `/tournaments/${m.tournament_id}`, label: m.tournaments?.name ?? "Tournament" }}
        title={`${m.a1p.full_name.split(" ")[0]} & ${m.a2p.full_name.split(" ")[0]} vs ${m.b1p.full_name.split(" ")[0]} & ${m.b2p.full_name.split(" ")[0]}`}
        sub={[cat && categoryLabel(cat.division, cat.level), m.round_label, m.court, fmtDate(m.played_on)].filter(Boolean).join(" · ")} />

      <LiveMatches initial={[m]} scope={{ kind: "match", id }} />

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

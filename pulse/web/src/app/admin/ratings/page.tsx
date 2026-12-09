import Link from "next/link";
import { Card, Empty, Notice, PageHeader, Pill, Section } from "@/components/ui";
import { isAdmin } from "@/lib/auth";
import { fmtDate, fmtRating } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { ReasonButton } from "../widgets";

export const metadata = { title: "Rating review · Admin" };

type Row = { player_id: string; full_name: string; gender: string; level: string; rating: number; sd: number; n_matches: number;
  current_rating: number | null; change: number | null };
const LEVELS = ["Advanced", "Intermediate", "Beginner"];

/** A finished rating run waits here until an admin publishes it (20261203000400). */
export default async function AdminRatings() {
  if (!(await isAdmin())) return null;
  const supabase = await createClient();
  const [{ data: runs }, { data: settings }, { data: promos }] = await Promise.all([
    supabase.from("rating_runs").select("id, status, phase, published, finished_at, n_matches, n_players, components, error, review_note, reviewed_at")
      .order("id", { ascending: false }).limit(8),
    supabase.from("rating_settings").select("levels_from, review_runs, promote_min_matches, promote_percentile, promote_min_group").maybeSingle(),
    supabase.from("player_promotions").select("player_id, level, from_level, promoted_at, players(full_name)").order("promoted_at", { ascending: false }).limit(20),
  ]);
  type Run = { id: number; status: string; phase: string; published: boolean; finished_at: string | null; n_matches: number | null;
    n_players: number | null; components: number | null; error: string | null; review_note: string | null; reviewed_at: string | null };
  const list = (runs ?? []) as Run[];
  const draft = list.find((r) => r.status === "done" && !r.published);
  const live = list.find((r) => r.published);
  const rows = draft ? (((await supabase.rpc("admin_rating_review", { p_run: draft.id })).data ?? []) as Row[]) : [];

  // per level and gender: how many, lowest / average / highest, typical uncertainty
  const groups = LEVELS.flatMap((lv) => ["M", "F"].map((g) => {
    const xs = rows.filter((r) => r.level === lv && r.gender === g);
    if (!xs.length) return null;
    const avg = (f: (r: Row) => number) => xs.reduce((s, r) => s + f(r), 0) / xs.length;
    return { lv, g, n: xs.length, lo: Math.min(...xs.map((r) => Number(r.rating))), hi: Math.max(...xs.map((r) => Number(r.rating))),
      avg: avg((r) => Number(r.rating)), sd: avg((r) => Number(r.sd)) };
  })).filter((x) => x !== null);
  const movers = rows.filter((r) => r.change != null).sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change))).slice(0, 10);
  const newcomers = rows.filter((r) => r.current_rating == null).length;
  const s = settings as { levels_from: string; review_runs: boolean; promote_min_matches: number; promote_percentile: number; promote_min_group: number } | null;

  return (
    <div className="space-y-6">
      <PageHeader title="Rating review"
        sub="A finished rating run waits here. Players only see new ratings after you publish them." />

      {!s?.review_runs && <Notice tone="warn" title="Review is off">New runs go public as soon as they finish.</Notice>}

      {draft ? (
        <Section title={`Draft run #${draft.id}`}>
          <Card className="space-y-4 p-5">
            <p className="text-sm text-ink-2">
              Finished {draft.finished_at ? fmtDate(draft.finished_at) : ""} · {draft.n_players ?? rows.length} players from {draft.n_matches ?? 0} matches
              {" "}· {newcomers} new to ratings{draft.components && draft.components > 1 ? ` · ${draft.components} separate scales` : ""}.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wide text-ink-3">
                  <tr><th className="py-2 pr-3">Level</th><th className="pr-3">Players</th><th className="pr-3 text-right">Lowest</th>
                    <th className="pr-3 text-right">Average</th><th className="pr-3 text-right">Highest</th><th className="text-right">Avg ±</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {groups.map((x) => (
                    <tr key={`${x.lv}${x.g}`}>
                      <td className="py-2 pr-3 font-semibold">{x.lv} · {x.g === "M" ? "Men" : "Women"}</td><td className="pr-3">{x.n}</td>
                      <td className="score pr-3 text-right">{x.lo.toFixed(2)}</td><td className="score pr-3 text-right font-bold">{x.avg.toFixed(2)}</td>
                      <td className="score pr-3 text-right">{x.hi.toFixed(2)}</td><td className="score text-right text-ink-3">{x.sd.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-ink-3">Check: within each level the order should look right to someone who watched the matches. Levels are rated separately, so compare players inside a level, not across.</p>
            <div className="flex flex-wrap gap-2">
              <ReasonButton fn="admin_publish_rating_run" args={{ p_run: draft.id }} variant="primary" label="Publish to players"
                prompt={`Publish run #${draft.id}? Every player's rating and level updates now.`} />
              <ReasonButton fn="admin_discard_rating_run" args={{ p_run: draft.id }} variant="danger" label="Discard"
                prompt={`Discard run #${draft.id}? Players keep the current ratings.`} />
            </div>
          </Card>
        </Section>
      ) : <Empty title="Nothing waiting">A run appears here after a tournament is recognised or a recompute finishes.</Empty>}

      {movers.length > 0 && (
        <Section title="Biggest changes">
          <Card className="divide-y divide-line">
            {movers.map((r) => (
              <Link key={r.player_id} href={`/admin/players/${r.player_id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-surface-2">
                <span className="min-w-0 flex-1 truncate font-semibold">{r.full_name} <span className="font-normal text-ink-3">· {r.level}</span></span>
                <span className="score text-ink-3">{fmtRating(r.current_rating)} → </span>
                <span className="score font-bold">{fmtRating(r.rating)}</span>
                <Pill tone={Number(r.change) >= 0 ? "brand" : "warn"}>{Number(r.change) >= 0 ? "+" : ""}{Number(r.change).toFixed(2)}</Pill>
              </Link>
            ))}
          </Card>
        </Section>
      )}

      {rows.length > 0 && (
        <Section title="Every player in the draft">
          <Card className="divide-y divide-line">
            {rows.map((r) => (
              <div key={r.player_id} className="flex items-center gap-3 px-4 py-2 text-sm">
                <span className="w-24 shrink-0 text-xs text-ink-3">{r.level} · {r.gender}</span>
                <Link href={`/admin/players/${r.player_id}`} className="min-w-0 flex-1 truncate hover:underline">{r.full_name}</Link>
                <span className="text-xs text-ink-3">{r.n_matches} m</span>
                <span className="score w-24 text-right">{fmtRating(r.rating)} <span className="text-ink-3">± {Number(r.sd).toFixed(1)}</span></span>
              </div>
            ))}
          </Card>
        </Section>
      )}

      <Section title="Settings">
        <Card className="space-y-3 p-5 text-sm">
          <p><b>Levels come from:</b> {s?.levels_from === "rating" ? "rating bands (one scale)" : "the highest level each player played, plus move-ups"}</p>
          {s?.levels_from !== "rating" && s && (
            <p className="text-ink-2">Move up one level after {s.promote_min_matches}+ rated matches when the bottom of a player&apos;s likely range is above
              {" "}{Math.round(Number(s.promote_percentile) * 100)}% of their level (men and women counted separately; at least {s.promote_min_group} rated players in the level). Never down.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <ReasonButton fn="admin_set_rating_review" args={{ p_on: !s?.review_runs }} label={s?.review_runs ? "Turn review off" : "Turn review on"}
              prompt={s?.review_runs ? "Publish future runs automatically, without review?" : "Hold future runs for review?"} />
            <ReasonButton fn="admin_set_levels_source" args={{ p_source: s?.levels_from === "rating" ? "entry" : "rating" }}
              label={s?.levels_from === "rating" ? "Use level played" : "Use rating bands"}
              prompt={s?.levels_from === "rating" ? "Go back to levels from the level played?" : "Switch levels to rating bands? Only do this once the statistics team has put all levels on one scale."} />
          </div>
        </Card>
      </Section>

      {(promos ?? []).length > 0 && (
        <Section title="Moved up">
          <Card className="divide-y divide-line">
            {((promos ?? []) as unknown as { player_id: string; level: string; from_level: string; promoted_at: string; players: { full_name: string } | null }[]).map((p) => (
              <Link key={p.player_id} href={`/admin/players/${p.player_id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-surface-2">
                <span className="flex-1 font-semibold">{p.players?.full_name ?? p.player_id}</span>
                <span className="text-ink-2">{LEVEL_NAME[p.from_level]} → {LEVEL_NAME[p.level]}</span>
                <span className="text-xs text-ink-3">{fmtDate(p.promoted_at)}</span>
              </Link>
            ))}
          </Card>
        </Section>
      )}

      {live && <p className="text-xs text-ink-3">Players currently see run #{live.id}{live.reviewed_at ? `, published ${fmtDate(live.reviewed_at)}${live.review_note ? ` (${live.review_note})` : ""}` : ""}.</p>}
    </div>
  );
}

const LEVEL_NAME: Record<string, string> = { beginner: "Beginner", medium: "Intermediate", pro: "Advanced" };

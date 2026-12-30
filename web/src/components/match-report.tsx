import Link from "next/link";
import { MatchClips, type Clip } from "@/components/match-clips";
import { Card, Notice, Section } from "@/components/ui";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

type PlayerStats = {
  slot: "a1" | "a2" | "b1" | "b2"; player_id: string; name: string; side: "left" | "right"; enough_data: boolean;
  distance_m: number; seen_minutes: number; top_speed_ms: number | null;
  zones: { net: number; mid: number; back: number };
  heatmap: number[][];                    // rows: 0 = at the net, down to the back wall; columns: their left to right
};
type Report = {
  players: PlayerStats[];
  teams: Partial<Record<"A" | "B", { gap_m: number | null; side_by_side_share: number | null }>>;
  rally_summary: { count: number; avg_length_s: number | null } | null;
  in_match: boolean; my_choice: boolean | null; not_agreed: number | null;
};

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Video stats and clips of one match. The database decides what this viewer gets
 *  (match_report and the match_clips policy); nothing is filtered here. */
export async function MatchReport({ supabase, matchId, teams }: {
  supabase: Client; matchId: string; teams: { A: string; B: string };
}) {
  const [{ data }, { data: clipRows }] = await Promise.all([
    supabase.rpc("match_report", { p_match: matchId }),
    supabase.from("match_clips")
      .select("id, rally_id, set_no, game_no, games, point_score, server, winner, leverage, won_set, won_match, duration_s, highlight_rank, storage_path")
      .eq("match_id", matchId).order("rally_id"),
  ]);
  const r = data as unknown as Report | null;
  if (!r) return null;
  const clips = (clipRows ?? []) as Clip[];
  const missing = r.not_agreed ?? 0;

  return (
    <Section title="Match report" id="report" className="scroll-mt-24">
      <div className="space-y-4">
        {r.in_match && !r.my_choice && (
          <Notice tone="brand" title="Your video stats are off">
            <p>Turn them on to get your heatmap, distance and clips from filmed matches.</p>
            <Link href="/me/profile#video" className="mt-1 inline-block font-semibold underline">Video settings</Link>
          </Notice>
        )}

        {clips.length > 0 ? <MatchClips matchId={matchId} clips={clips} teams={teams} inMatch={r.in_match} />
          : missing > 0 && (
            <Card className="px-5 py-4 text-sm text-ink-2">
              Clips show all four players, so they appear only when all four have agreed. {missing} of 4 {missing === 1 ? "hasn't" : "haven't"} yet.
            </Card>
          )}

        {r.players.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {r.players.map((p) => <PlayerCard key={p.slot} p={p} />)}
          </div>
        )}

        {(["A", "B"] as const).some((t) => r.teams[t]?.gap_m != null) && (
          <Card className="divide-y divide-line">
            {(["A", "B"] as const).map((t) => r.teams[t]?.gap_m != null && (
              <div key={t} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm">
                <span className="font-semibold">{teams[t]}</span>
                <span className="text-ink-2">
                  <b className="score text-ink">{r.teams[t]!.gap_m!.toFixed(1)} m</b> apart on average
                  {r.teams[t]!.side_by_side_share != null && <>, side by side <b className="score text-ink">{pct(r.teams[t]!.side_by_side_share!)}</b> of the time</>}
                </span>
              </div>
            ))}
          </Card>
        )}

        <p className="text-xs text-ink-3">
          {r.rally_summary && <>{r.rally_summary.count} points{r.rally_summary.avg_length_s ? `, ${r.rally_summary.avg_length_s} s on average` : ""}. </>}
          Measured from one camera, so distances are estimates. They never change a PULSE rating.
        </p>
      </div>
    </Section>
  );
}

function PlayerCard({ p }: { p: PlayerStats }) {
  return (
    <Card className="p-4">
      <div className="flex items-baseline justify-between gap-2">
        <Link href={`/players/${p.player_id}`} className="min-w-0 truncate font-semibold hover:underline">{p.name}</Link>
        <span className="shrink-0 text-xs text-ink-3">{p.side === "left" ? "Left (revés)" : "Right (drive)"}</span>
      </div>
      {p.enough_data ? (
        <div className="mt-3 flex gap-4">
          <Heatmap grid={p.heatmap} name={p.name} />
          <dl className="min-w-0 flex-1 space-y-2.5">
            <Row label="Distance" value={p.distance_m >= 1000 ? `${(p.distance_m / 1000).toFixed(1)} km` : `${p.distance_m} m`} />
            <Row label="At the net" value={pct(p.zones.net)} />
            <Row label="Mid-court" value={pct(p.zones.mid)} />
            <Row label="At the back" value={pct(p.zones.back)} />
          </dl>
        </div>
      ) : (
        <p className="mt-3 rounded-xl bg-surface-2 px-4 py-6 text-center text-sm text-ink-2">
          Not enough data. The camera didn&apos;t see this player clearly for enough of the match.
        </p>
      )}
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className="score text-xl font-bold leading-tight">{value}</dd>
    </div>
  );
}

/** Half a court from behind the player: net at the top. Darker = more time there. */
function Heatmap({ grid, name }: { grid: number[][]; name: string }) {
  const rows = grid.length, cols = grid[0]?.length ?? 0;
  if (!rows || !cols) return null;
  // the 98th percentile as full colour, so one very busy spot doesn't hide the rest
  const sorted = grid.flat().filter((v) => v > 0).sort((a, b) => a - b);
  const top = sorted[Math.floor(sorted.length * 0.98)] || 1;
  const service = (6.95 / 10) * rows;
  return (
    <svg viewBox={`-0.5 -1 ${cols + 1} ${rows + 1.5}`} className="h-44 w-auto shrink-0" role="img"
      aria-label={`Where ${name} spent the match, net at the top`}>
      <rect width={cols} height={rows} fill="var(--surface-2)" />
      {grid.map((row, y) => row.map((v, x) => v > 0 && (
        <rect key={`${y}-${x}`} x={x} y={y} width={1.02} height={1.02} fill="var(--brand)" fillOpacity={Math.min(1, 0.08 + 0.92 * (v / top))} />
      )))}
      <g stroke="var(--ink-3)" strokeWidth="0.12" fill="none">
        <rect width={cols} height={rows} />
        <path d={`M0 ${service}H${cols}M${cols / 2} 0V${service}`} />
      </g>
      <path d={`M-0.4 0H${cols + 0.4}`} stroke="var(--ink)" strokeWidth="0.45" />
    </svg>
  );
}

"use client";

import { MatchCard } from "@/components/match-card";
import { Empty } from "@/components/ui";
import type { MatchRow } from "@/lib/queries";
import { type LiveScope, useLiveMatches } from "@/lib/use-live-matches";

const ORDER: Record<MatchRow["status"], number> = { live: 0, scheduled: 1, final: 2, voided: 3 };

/** A list of match cards kept current by pushed score updates. */
export function LiveMatches({ initial, scope, showTournament = false, empty, groupByRound = false, sport = null }: {
  initial: MatchRow[];
  scope: LiveScope;
  showTournament?: boolean;
  empty?: { title: string; body?: string };
  groupByRound?: boolean;
  /** Show only this sport (matches carry their tournament's sport). */
  sport?: string | null;
}) {
  const { rows } = useLiveMatches(initial, scope);
  const sorted = rows.filter((m) => !sport || m.tournaments?.sport === sport).sort((a, b) =>
    ORDER[a.status] - ORDER[b.status] ||
    (a.scheduled_at ?? a.played_on ?? "").localeCompare(b.scheduled_at ?? b.played_on ?? ""));

  if (!sorted.length) {
    return empty ? <Empty title={empty.title}>{empty.body}</Empty> : null;
  }

  if (!groupByRound) {
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {sorted.map((m) => <MatchCard key={m.id} m={m} showTournament={showTournament} />)}
      </div>
    );
  }

  const groups = new Map<string, MatchRow[]>();
  for (const m of sorted) {
    const k = m.status === "live" ? "Live now" : m.status === "scheduled" ? "Up next" : (m.round_label || "Results");
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  return (
    <div className="space-y-5">
      {[...groups].map(([k, ms]) => (
        <div key={k} className="space-y-2">
          <h3 className="text-sm font-bold uppercase tracking-wide text-ink-3">{k}</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {ms.map((m) => <MatchCard key={m.id} m={m} showTournament={showTournament} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

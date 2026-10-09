"use client";

import { useState } from "react";
import { type Scoring, SCORING_LABEL } from "@/lib/queries";
import { isPreset, type Rules, rulesOf, scoringLabel } from "@/lib/scoring";

const small = "min-h-10 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink focus:border-brand focus:outline-none";

/**
 * Scoring rules for a category: pick a ready-made format, or "Custom rules" and
 * set every number yourself (sets, games per set, tie-break, deciding set).
 * Emits a preset key or a JSON rules object; the database validates it again.
 */
export function ScoringEditor({ value, onChange, disabled, compact }: {
  value: Scoring; onChange: (v: Scoring) => void; disabled?: boolean; compact?: boolean;
}) {
  const [custom, setCustom] = useState(!isPreset(value));
  const r = rulesOf(value);
  const set = (patch: Partial<Rules>) => {
    const next = { ...r, ...patch };
    if (next.win_by === 1) next.tiebreak = false;
    if (next.tb_at > next.games) next.tb_at = next.games;
    if (next.sets === 1) next.decider = "set";
    onChange(JSON.stringify(next));
  };
  const num = (v: string, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };

  return (
    <div className="space-y-2">
      <select className={small} disabled={disabled} aria-label="Scoring format"
        value={custom ? "custom" : value}
        onChange={(e) => {
          if (e.target.value === "custom") { setCustom(true); onChange(JSON.stringify(r)); }
          else { setCustom(false); onChange(e.target.value); }
        }}>
        {Object.keys(SCORING_LABEL).map((k) => <option key={k} value={k}>{SCORING_LABEL[k]}</option>)}
        <option value="custom">Custom rules…</option>
      </select>

      {custom && (
        <div className={`grid gap-2 rounded-xl border border-line bg-surface-2 p-3 ${compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`}>
          <label className="space-y-1 text-xs font-semibold">Sets in a match
            <select className={`${small} w-full`} disabled={disabled || r.timed} value={r.sets} onChange={(e) => set({ sets: Number(e.target.value) })}>
              {[1, 3, 5, 7].map((n) => <option key={n} value={n}>{n === 1 ? "1 set" : `Best of ${n}`}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">Games to win a set
            <input className={`${small} w-full`} type="number" inputMode="numeric" min={1} max={20} disabled={disabled || r.timed}
              value={r.games} onChange={(e) => set({ games: num(e.target.value, 1, 20, 6) })} />
          </label>
          <label className="space-y-1 text-xs font-semibold">Win a set by
            <select className={`${small} w-full`} disabled={disabled || r.timed} value={r.win_by} onChange={(e) => set({ win_by: Number(e.target.value) as 1 | 2 })}>
              <option value={2}>2 games</option>
              <option value={1}>1 game</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-1">
            <input type="checkbox" disabled={disabled || r.timed || r.win_by === 1} checked={r.tiebreak}
              onChange={(e) => set({ tiebreak: e.target.checked })} className="h-4 w-4" />
            Tie-break in a set
          </label>
          {r.tiebreak && !r.timed && (
            <>
              <label className="space-y-1 text-xs font-semibold">Tie-break at (games each)
                <input className={`${small} w-full`} type="number" inputMode="numeric" min={1} max={r.games} disabled={disabled}
                  value={r.tb_at} onChange={(e) => set({ tb_at: num(e.target.value, 1, r.games, r.games) })} />
              </label>
              <label className="space-y-1 text-xs font-semibold">Tie-break to (points)
                <input className={`${small} w-full`} type="number" inputMode="numeric" min={3} max={30} disabled={disabled}
                  value={r.tb_points} onChange={(e) => set({ tb_points: num(e.target.value, 3, 30, 7) })} />
              </label>
            </>
          )}

          {r.sets > 1 && !r.timed && (
            <>
              <label className="space-y-1 text-xs font-semibold">Deciding set
                <select className={`${small} w-full`} disabled={disabled} value={r.decider} onChange={(e) => set({ decider: e.target.value as "set" | "super" })}>
                  <option value="set">Normal set</option>
                  <option value="super">Super tie-break</option>
                </select>
              </label>
              {r.decider === "super" && (
                <label className="space-y-1 text-xs font-semibold">Super tie-break to
                  <input className={`${small} w-full`} type="number" inputMode="numeric" min={3} max={30} disabled={disabled}
                    value={r.super_points} onChange={(e) => set({ super_points: num(e.target.value, 3, 30, 10) })} />
                </label>
              )}
            </>
          )}

          <label className="col-span-full flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" disabled={disabled} checked={r.timed} onChange={(e) => set({ timed: e.target.checked })} className="h-4 w-4" />
            Free scoring (timed rounds, Americano): any score, highest games wins
          </label>
        </div>
      )}
      <p className="text-xs text-ink-3">{scoringLabel(value)}. Points inside a game (15, 30, 40, deuce, advantage) are called on court; PULSE records games.</p>
    </div>
  );
}

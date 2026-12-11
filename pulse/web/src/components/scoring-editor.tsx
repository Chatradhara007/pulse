"use client";

import { useState } from "react";
import { type Scoring, SCORING_LABEL } from "@/lib/queries";
import { isPreset, type Rules, rulesOf, scoringLabel } from "@/lib/scoring";
import { isPb, pbJson, pbLabel, pbRules, type PbRules, presetsFor } from "@/lib/pickleball";

const small = "min-h-10 rounded-[10px] border border-line bg-surface-2 px-2.5 py-1.5 text-sm text-ink focus:border-brand focus:outline-none";

/**
 * Scoring rules for a category: pick a ready-made format, or "Custom rules" and
 * set every number yourself (sets, games per set, tie-break, deciding set).
 * Emits a preset key or a JSON rules object; the database validates it again.
 */
export function ScoringEditor({ value, onChange, disabled, compact }: {
  value: Scoring; onChange: (v: Scoring) => void; disabled?: boolean; compact?: boolean;
}) {
  if (isPb(value)) return <PbScoringEditor value={value} onChange={onChange} disabled={disabled} />;
  return <PadelScoringEditor value={value} onChange={onChange} disabled={disabled} compact={compact} />;
}

/** Pickleball / badminton: a ready-made format, or set games, points, win-by, cap and a shorter decider. */
function PbScoringEditor({ value, onChange, disabled }: { value: Scoring; onChange: (v: Scoring) => void; disabled?: boolean }) {
  const r = pbRules(value);
  const PB_PRESETS = presetsFor(r.sport ?? "pickleball");
  const emit = (patch: Partial<PbRules>) => {
    const n = { ...r, ...patch };
    if (n.best_of === 1) n.decider_points = 0;
    if (n.decider_points >= n.points) n.decider_points = 0;
    if (n.cap && n.cap <= n.points) n.cap = n.points + 4;
    onChange(pbJson(n));
  };
  const current = PB_PRESETS.find((p) => { const q = pbRules(p.key); return q.best_of === r.best_of && q.points === r.points && r.win_by === 2 && r.cap === q.cap && !r.decider_points; });
  const chip = (on: boolean) => `min-h-10 rounded-[10px] border px-3 text-sm font-semibold ${on ? "border-ink bg-ink text-bg" : "border-line"}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {PB_PRESETS.map((p) => (
          <button key={p.key} type="button" disabled={disabled} title={p.use} className={chip(current?.key === p.key)}
            onClick={() => onChange(pbJson(pbRules(p.key)))}>{p.label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-2">Best of
          <select className={small} disabled={disabled} value={r.best_of} onChange={(e) => emit({ best_of: Number(e.target.value) as 1 | 3 | 5 })}>
            {[1, 3, 5].map((n) => <option key={n} value={n}>{n} game{n > 1 ? "s" : ""}</option>)}
          </select></label>
        <label className="flex items-center gap-2">to
          <select className={small} disabled={disabled} value={r.points} onChange={(e) => emit({ points: Number(e.target.value) })}>
            {[7, 9, 11, 15, 21].map((n) => <option key={n} value={n}>{n} points</option>)}
          </select></label>
        <label className="flex items-center gap-2">win by
          <select className={small} disabled={disabled} value={r.win_by} onChange={(e) => emit({ win_by: Number(e.target.value) as 1 | 2 })}>
            <option value={2}>2</option><option value={1}>1</option>
          </select></label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4" disabled={disabled} checked={r.cap > 0} onChange={(e) => emit({ cap: e.target.checked ? r.points + 4 : 0 })} />
          hard cap{r.cap > 0 && <input type="number" className={`${small} w-16`} disabled={disabled} min={r.points + 1} max={30} value={r.cap}
            onChange={(e) => emit({ cap: Math.min(30, Math.max(r.points + 1, Number(e.target.value) || r.points + 4)) })} />}
        </label>
        {r.best_of > 1 && (
          <label className="flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4" disabled={disabled} checked={r.decider_points > 0}
              onChange={(e) => emit({ decider_points: e.target.checked ? Math.min(9, r.points - 2) : 0 })} />
            shorter deciding game{r.decider_points > 0 && (
              <select className={small} disabled={disabled} value={r.decider_points} onChange={(e) => emit({ decider_points: Number(e.target.value) })}>
                {[7, 9].filter((n) => n < r.points).map((n) => <option key={n} value={n}>to {n}</option>)}
              </select>)}
          </label>
        )}
      </div>
      <p className="text-xs text-ink-3">{pbLabel(value)}</p>
    </div>
  );
}

function PadelScoringEditor({ value, onChange, disabled, compact }: {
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

  // The common padel format on match day: one set, "first to N", tie-break one game earlier.
  const oneSet = !r.timed && r.sets === 1;
  const firstTo = (n: number) => {
    const g = Math.min(12, Math.max(2, n));
    setCustom(true);
    onChange(JSON.stringify({ ...r, sets: 1, decider: "set", games: g, win_by: 2, tiebreak: true, tb_at: g - 1 }));
  };
  const stepBtn = "grid h-11 w-11 place-items-center rounded-[10px] border border-line bg-surface-2 text-xl font-semibold text-ink hover:border-ink-3 disabled:opacity-40";

  return (
    <div className="space-y-2">
      {oneSet && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2" role="group" aria-label="Games to win">
          <span className="flex items-center gap-2">
            <span className="text-sm text-ink-2">First to</span>
            <button type="button" className={stepBtn} disabled={disabled || r.games <= 2} aria-label="One game fewer" onClick={() => firstTo(r.games - 1)}>−</button>
            <span className="score w-9 text-center text-[30px] font-bold leading-none">{r.games}</span>
            <button type="button" className={stepBtn} disabled={disabled || r.games >= 12} aria-label="One game more" onClick={() => firstTo(r.games + 1)}>+</button>
          </span>
          {r.tiebreak && (
            <span className="text-sm text-ink-2">Tie-break at <span className="score text-lg font-semibold text-ink">{r.tb_at}–{r.tb_at}</span></span>
          )}
        </div>
      )}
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
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input type="checkbox" disabled={disabled} checked={!!r.tb_golden}
                  onChange={(e) => set({ tb_golden: e.target.checked })} className="h-4 w-4" />
                Golden point at {r.tb_points - 1}-{r.tb_points - 1} in the tie-break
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

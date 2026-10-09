/**
 * Conductor tools — port of the parts of pulse/conductor.py the website uses.
 * Bands label a rating; they never feed back into it.
 */

import type { Match } from "./model.ts";
import type { FitResult } from "./fit.ts";

/** Is the match graph one comparable pool? (connectivity_report) */
export function connectivity(matches: readonly Match[]) {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) {
      parent.set(r, parent.get(parent.get(r)!)!);
      r = parent.get(r)!;
    }
    return r;
  };
  for (const m of matches) {
    const ps = [...m.team_a, ...m.team_b];
    for (const q of ps.slice(1)) {
      const a = find(ps[0]), b = find(q);
      if (a !== b) parent.set(a, b);
    }
  }
  const sizes = new Map<string, number>();
  for (const p of parent.keys()) {
    const r = find(p);
    sizes.set(r, (sizes.get(r) ?? 0) + 1);
  }
  const s = [...sizes.values()].sort((a, b) => b - a);
  return { players: parent.size, components: s.length, largest_component: s[0] ?? 0, component_sizes: s.slice(0, 6) };
}

/** Players rating at or above the mean of the category ABOVE the one they
 *  entered, and confident enough to trust it. Routed to a human, never
 *  auto-actioned. (sandbagging_flags, default threshold) */
export function sandbaggingFlags(fit: FitResult) {
  const order = Object.keys(fit.category_means);
  const out: { player: string; rating: number; entered: string; belongs_at: string; excess: number }[] = [];
  for (const p of fit.players) {
    const idx = order.indexOf(p.entry_category);
    if (idx < 0 || idx === order.length - 1) continue;
    const above = order[idx + 1];
    const excess = p.rating - fit.category_means[above];
    if (excess >= 0 && p.seedable) {
      out.push({ player: p.player, rating: p.rating, entered: p.entry_category, belongs_at: above, excess });
    }
  }
  return out.sort((a, b) => b.excess - a.excess);
}

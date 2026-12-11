/**
 * PULSE core rating model — TypeScript port of pulse/model.py.
 *
 * Python is the reference. Every formula, constant and prior here mirrors
 * model.py; tools/parity checks the two agree. Two things differ, both forced
 * by the Supabase Edge Function limits (256 MB, 2 s CPU per request):
 *
 *   1. The Hessian is sparse (CSR), not dense, and the posterior variances are
 *      obtained with conjugate-gradient solves instead of a full inverse.
 *   2. The optimiser and the variance pass are resumable steppers, so a refit
 *      can be spread over many short invocations (see fit.ts).
 *
 * Only erasable TypeScript syntax is used so the same file runs under Deno
 * (Edge Functions) and Node (tests) without a build step.
 */

// ---------------------------------------------------------------------------
// Display scale
// ---------------------------------------------------------------------------
// A 1.00 PULSE gap between two PAIRS => the stronger pair wins 65% of games.
// sigmoid(x) = 0.65  =>  x = 0.6190
export const LOGITS_PER_PULSE_POINT = 0.6190;
export const PULSE_ANCHOR = 5.0;
export const PULSE_MIN = 1.0;
export const PULSE_MAX = 10.0;

export function toPulse(theta: number): number {
  const v = PULSE_ANCHOR + theta / LOGITS_PER_PULSE_POINT;
  return Math.min(PULSE_MAX, Math.max(PULSE_MIN, v));
}

export function fromPulse(pulse: number): number {
  return (pulse - PULSE_ANCHOR) * LOGITS_PER_PULSE_POINT;
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

export const CATEGORIES = ["Beginner", "Intermediate", "Advanced"] as const;

export interface Match {
  tournament_id: string;
  day: number; // days since a fixed epoch
  category: string; // entry category of the draw
  team_a: [string, string];
  team_b: [string, string];
  games_a: number;
  games_b: number;
  stage?: string;
}

export interface PulseConfig {
  gamma: number;
  tau: number;
  prior_sd: number;
  /** PULSE points between neighbouring levels in the default prior. */
  level_spread: number;
  /** SD (logits) of each level mean around its default position. */
  category_prior_sd: number;
  smooth_eps: number;
  min_drift_years: number;
}

/** Default level means in logits (Beginner, Intermediate, Advanced), as level_means() in model.py. */
export function levelMeans(spreadPoints: number): number[] {
  return CATEGORIES.map((_, k) => fromPulse(PULSE_ANCHOR + (k - 1) * spreadPoints));
}

/** Library defaults, as in model.py. Production passes gamma/tau explicitly. */
export function makeConfig(over: Partial<PulseConfig> = {}): PulseConfig {
  return {
    gamma: 0.15,
    tau: 0.55,
    prior_sd: 0.90,
    level_spread: 1.8,
    category_prior_sd: 1.0,
    smooth_eps: 0.05,
    min_drift_years: 1.0 / 365.0,
    ...over,
  };
}

// ---------------------------------------------------------------------------
// Pair aggregation
// ---------------------------------------------------------------------------

/** T = (t1 + t2)/2 - gamma * |t1 - t2|  (|.| smoothed by eps). */
export function pairStrength(t1: number, t2: number, gamma: number, eps = 0.05): number {
  const u = t1 - t2;
  return 0.5 * (t1 + t2) - gamma * Math.sqrt(u * u + eps * eps);
}

/** dT/dt1, dT/dt2 — this IS the credit-assignment rule. */
export function pairStrengthGrad(t1: number, t2: number, gamma: number, eps = 0.05): [number, number] {
  const u = t1 - t2;
  const d = u / Math.sqrt(u * u + eps * eps);
  return [0.5 - gamma * d, 0.5 + gamma * d];
}

// ---------------------------------------------------------------------------
// Layout + prepared arrays (mirrors _build_layout and PulseModel._prepare)
// ---------------------------------------------------------------------------

export interface Prep {
  players: string[];
  nodeDays: number[][];
  nodeOffset: Int32Array;
  latest: Int32Array; // latest node index per player
  nNodes: number;
  catOffset: number;
  size: number;
  categories: string[];
  entryCategory: string[]; // per player
  // match terms
  idx: Int32Array; // 4 per match
  gamesA: Float64Array;
  nGames: Float64Array;
  // drift edges
  ei: Int32Array;
  ej: Int32Array;
  eprec: Float64Array;
  // initial-node prior
  i0: Int32Array;
  ic: Int32Array;
  // bookkeeping for results
  nMatches: Int32Array;
  partners: Map<string, number>[]; // per player: partner -> times partnered
}

/** Python's sorted() on ASCII ids == code-unit order; localeCompare is not. */
function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function prepare(matches: readonly Match[], cfg: PulseConfig): Prep {
  const daysOf = new Map<string, Set<number>>();
  for (const m of matches) {
    for (const p of [...m.team_a, ...m.team_b]) {
      let s = daysOf.get(p);
      if (!s) daysOf.set(p, (s = new Set()));
      s.add(m.day);
    }
  }
  const players = [...daysOf.keys()].sort(cmpStr);
  const pIndex = new Map<string, number>();
  players.forEach((p, i) => pIndex.set(p, i));

  const nodeDays: number[][] = [];
  const nodeOffset = new Int32Array(players.length);
  const dayIndex: Map<number, number>[] = [];
  let cursor = 0;
  players.forEach((p, i) => {
    const days = [...daysOf.get(p)!].sort((a, b) => a - b);
    nodeDays.push(days);
    nodeOffset[i] = cursor;
    const dm = new Map<number, number>();
    days.forEach((d, k) => dm.set(d, cursor + k));
    dayIndex.push(dm);
    cursor += days.length;
  });
  const nNodes = cursor;
  const categories = [...CATEGORIES] as string[];
  const catOffset = nNodes;
  const size = nNodes + categories.length;

  const latest = new Int32Array(players.length);
  players.forEach((_, i) => (latest[i] = nodeOffset[i] + nodeDays[i].length - 1));

  const M = matches.length;
  const idx = new Int32Array(M * 4);
  const gamesA = new Float64Array(M);
  const nGames = new Float64Array(M);
  const nodeOf = (p: string, day: number) => dayIndex[pIndex.get(p)!].get(day)!;
  matches.forEach((m, k) => {
    idx[4 * k] = nodeOf(m.team_a[0], m.day);
    idx[4 * k + 1] = nodeOf(m.team_a[1], m.day);
    idx[4 * k + 2] = nodeOf(m.team_b[0], m.day);
    idx[4 * k + 3] = nodeOf(m.team_b[1], m.day);
    gamesA[k] = m.games_a;
    nGames[k] = m.games_a + m.games_b;
  });

  // Entry category = the HIGHEST level a player has played in (see model.py:
  // entering a higher draw is the strongest evidence of where someone belongs).
  const highest = new Map<string, number>();
  for (const m of matches) {
    const lv = categories.indexOf(m.category);
    if (lv < 0) continue;
    for (const p of [...m.team_a, ...m.team_b]) {
      if (lv > (highest.get(p) ?? -1)) highest.set(p, lv);
    }
  }
  const fallback = Math.floor(categories.length / 2);
  const entryCategory = players.map((p) => categories[highest.get(p) ?? fallback]);

  const ei: number[] = [], ej: number[] = [], ep: number[] = [];
  players.forEach((_, i) => {
    const days = nodeDays[i];
    const base = nodeOffset[i];
    for (let k = 0; k < days.length - 1; k++) {
      const dt = Math.max((days[k + 1] - days[k]) / 365.0, cfg.min_drift_years);
      ei.push(base + k);
      ej.push(base + k + 1);
      ep.push(1.0 / (cfg.tau * cfg.tau * dt));
    }
  });

  const i0 = new Int32Array(players.length);
  const ic = new Int32Array(players.length);
  players.forEach((_, i) => {
    i0[i] = nodeOffset[i];
    ic[i] = catOffset + categories.indexOf(entryCategory[i]);
  });

  const nMatches = new Int32Array(players.length);
  const partners: Map<string, number>[] = players.map(() => new Map());
  for (const m of matches) {
    for (const team of [m.team_a, m.team_b]) {
      for (const [a, b] of [[team[0], team[1]], [team[1], team[0]]]) {
        const ia = pIndex.get(a)!;
        nMatches[ia] += 1;
        partners[ia].set(b, (partners[ia].get(b) ?? 0) + 1);
      }
    }
  }

  return {
    players, nodeDays, nodeOffset, latest, nNodes, catOffset, size, categories,
    entryCategory, idx, gamesA, nGames,
    ei: Int32Array.from(ei), ej: Int32Array.from(ej), eprec: Float64Array.from(ep),
    i0, ic, nMatches, partners,
  };
}

/** Optimiser warm start, as in PulseModel.fit. */
export function initialPoint(prep: Prep, cfg: PulseConfig = makeConfig()): Float64Array {
  const x = new Float64Array(prep.size);
  const lm = levelMeans(cfg.level_spread);
  prep.categories.forEach((_, k) => {
    x[prep.catOffset + k] = lm[k];
  });
  prep.players.forEach((_, i) => {
    const c = x[prep.catOffset + prep.categories.indexOf(prep.entryCategory[i])];
    const base = prep.nodeOffset[i];
    for (let k = 0; k < prep.nodeDays[i].length; k++) x[base + k] = c;
  });
  return x;
}

// ---------------------------------------------------------------------------
// Objective: negative log posterior and its gradient (mirrors _objective)
// ---------------------------------------------------------------------------

export function objective(x: Float64Array, prep: Prep, cfg: PulseConfig, g: Float64Array): number {
  const { idx, gamesA, nGames } = prep;
  const gam = cfg.gamma, eps = cfg.smooth_eps;
  g.fill(0);
  let nll = 0;

  const M = gamesA.length;
  for (let k = 0; k < M; k++) {
    const a1 = idx[4 * k], a2 = idx[4 * k + 1], b1 = idx[4 * k + 2], b2 = idx[4 * k + 3];
    const t1 = x[a1], t2 = x[a2], t3 = x[b1], t4 = x[b2];
    const uA = t1 - t2, uB = t3 - t4;
    const sA = Math.sqrt(uA * uA + eps * eps), sB = Math.sqrt(uB * uB + eps * eps);
    const TA = 0.5 * (t1 + t2) - gam * sA;
    const TB = 0.5 * (t3 + t4) - gam * sB;
    const d = TA - TB;
    const dc = d < -30 ? -30 : d > 30 ? 30 : d;
    const p = 1.0 / (1.0 + Math.exp(-dc));
    const ga = gamesA[k], n = nGames[k];
    nll -= ga * Math.log(p + 1e-12) + (n - ga) * Math.log(1 - p + 1e-12);

    const dd = n * p - ga;
    const dA = uA / sA, dB = uB / sB;
    g[a1] += dd * (0.5 - gam * dA);
    g[a2] += dd * (0.5 + gam * dA);
    g[b1] -= dd * (0.5 - gam * dB);
    g[b2] -= dd * (0.5 + gam * dB);
  }

  const { ei, ej, eprec } = prep;
  for (let e = 0; e < ei.length; e++) {
    const diff = x[ej[e]] - x[ei[e]];
    nll += 0.5 * eprec[e] * diff * diff;
    const gd = eprec[e] * diff;
    g[ej[e]] += gd;
    g[ei[e]] -= gd;
  }

  const inv = 1.0 / (cfg.prior_sd * cfg.prior_sd);
  const { i0, ic } = prep;
  for (let i = 0; i < i0.length; i++) {
    const dev = x[i0[i]] - x[ic[i]];
    nll += 0.5 * dev * dev * inv;
    g[i0[i]] += dev * inv;
    g[ic[i]] -= dev * inv;
  }

  const cinv = 1.0 / (cfg.category_prior_sd * cfg.category_prior_sd);
  const lm = levelMeans(cfg.level_spread);
  for (let c = prep.catOffset; c < prep.size; c++) {
    const dev = x[c] - lm[c - prep.catOffset];
    nll += 0.5 * dev * dev * cinv;
    g[c] += dev * cinv;
  }
  return nll;
}

/** Shift so the population's latest skills average zero (display anchor). */
export function centre(x: Float64Array, prep: Prep): Float64Array {
  let s = 0;
  for (let i = 0; i < prep.latest.length; i++) s += x[prep.latest[i]];
  const shift = s / prep.latest.length;
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] - shift;
  return out;
}

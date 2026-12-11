/**
 * A refit as a resumable job: optimise -> variance -> done.
 *
 * Each call to `advance` works until the deadline and returns the updated
 * state. In production the state is saved between Edge Function invocations
 * (see codec.ts); in tests `fitAll` runs it to completion in one go.
 *
 * Uncertainty mirrors PulseRatings.sd(): the variance of (player - population
 * mean), i.e. r' H^-1 r with r = e_player - u, u = 1/P on every player's
 * latest node. That is _cov_rel(i, i) written as one solve instead of a full
 * inverse. The same solve gives the covariance with the player's main partner
 * (partner_correlation, used by the identifiability report).
 */

import {
  centre, initialPoint, LOGITS_PER_PULSE_POINT, type Match, objective, type Prep, prepare,
  type PulseConfig, toPulse,
} from "./model.ts";
import { lbfgsInit, lbfgsRun, type LbfgsState } from "./lbfgs.ts";
import { buildHessian, type CSR, pcg } from "./sparse.ts";

export const SEEDABLE_SD = 0.75;
export const ENGINE_VERSION = "pulse-ts-1.1.0";

export type Phase = "optimise" | "variance" | "done";

export interface JobState {
  phase: Phase;
  opt: LbfgsState | null;
  xc: Float64Array | null; // centred MAP estimate
  nextPlayer: number;
  q: Float64Array; // relative variance per player (logit^2)
  cross: Float64Array; // relative covariance with main partner
  mainPartner: Int32Array; // player index, -1 if none
  cgIters: number;
}

export interface PlayerRating {
  player: string;
  rating: number;
  sd: number;
  seedable: boolean;
  n_matches: number;
  n_partners: number;
  entry_category: string;
  main_partner: string | null;
  partner_corr: number;
  history: [number, number][]; // [day, PULSE]
}

export interface FitResult {
  players: PlayerRating[];
  category_means: Record<string, number>;
  optimiser: { iterations: number; evaluations: number; message: string };
  cg_iterations: number;
}

export function mainPartners(prep: Prep): Int32Array {
  const pIndex = new Map(prep.players.map((p, i) => [p, i] as const));
  return Int32Array.from(prep.partners.map((mates) => {
    let best: string | null = null, bestN = -1;
    for (const [mate, n] of mates) if (n > bestN) { best = mate; bestN = n; }
    return best === null ? -1 : pIndex.get(best)!;
  }));
}

export function startJob(prep: Prep): JobState {
  const P = prep.players.length;
  return {
    phase: "optimise", opt: null, xc: null, nextPlayer: 0,
    q: new Float64Array(P), cross: new Float64Array(P),
    mainPartner: mainPartners(prep), cgIters: 0,
  };
}

/** Advance the job until `deadline` (performance.now() ms). */
export function advance(st: JobState, prep: Prep, cfg: PulseConfig, deadline = Infinity): JobState {
  const fg = (x: Float64Array, g: Float64Array) => objective(x, prep, cfg, g);

  if (st.phase === "optimise") {
    st.opt ??= lbfgsInit(initialPoint(prep, cfg), fg);
    lbfgsRun(st.opt, fg, deadline);
    if (!st.opt.done) return st;
    st.xc = centre(st.opt.x, prep);
    st.phase = "variance";
    if (deadline !== Infinity) return st; // start the variance pass in a fresh step
  }

  if (st.phase === "variance") {
    const H: CSR = buildHessian(st.xc!, prep, cfg);
    const P = prep.players.length;
    const latest = prep.latest;
    const r = new Float64Array(H.n);
    const y = new Float64Array(H.n);
    // Start a solve only if the slowest one so far would still finish before
    // the deadline — a step must never overrun the 2 s CPU cap mid-solve.
    let slowest = 0;
    while (st.nextPlayer < P && performance.now() + slowest < deadline) {
      const t0 = performance.now();
      const i = st.nextPlayer;
      r.fill(0);
      for (let k = 0; k < P; k++) r[latest[k]] = -1 / P;
      r[latest[i]] += 1;
      y.fill(0);
      st.cgIters += pcg(H, r, y);
      let q = 0;
      for (let k = 0; k < H.n; k++) q += r[k] * y[k];
      st.q[i] = q;
      const j = st.mainPartner[i];
      if (j >= 0) {
        let mean = 0;
        for (let k = 0; k < P; k++) mean += y[latest[k]];
        st.cross[i] = y[latest[j]] - mean / P;
      }
      st.nextPlayer++;
      slowest = Math.max(slowest, performance.now() - t0);
    }
    if (st.nextPlayer >= P) st.phase = "done";
  }
  return st;
}

export function result(st: JobState, prep: Prep): FitResult {
  if (st.phase !== "done" || !st.xc || !st.opt) throw new Error("job not finished");
  const x = st.xc;
  const sdLogit = (i: number) => Math.sqrt(Math.max(st.q[i], 0));
  const players: PlayerRating[] = prep.players.map((p, i) => {
    const sd = sdLogit(i) / LOGITS_PER_PULSE_POINT;
    const j = st.mainPartner[i];
    const denom = j >= 0 ? sdLogit(i) * sdLogit(j) : 0;
    const base = prep.nodeOffset[i];
    return {
      player: p,
      rating: toPulse(x[prep.latest[i]]),
      sd,
      seedable: sd <= SEEDABLE_SD,
      n_matches: prep.nMatches[i],
      n_partners: prep.partners[i].size,
      entry_category: prep.entryCategory[i],
      main_partner: j >= 0 ? prep.players[j] : null,
      partner_corr: denom > 0 ? st.cross[i] / denom : 0,
      history: prep.nodeDays[i].map((d, k) => [d, toPulse(x[base + k])] as [number, number]),
    };
  });
  const category_means: Record<string, number> = {};
  prep.categories.forEach((c, k) => (category_means[c] = toPulse(x[prep.catOffset + k])));
  return {
    players,
    category_means,
    optimiser: { iterations: st.opt.iter, evaluations: st.opt.evals, message: st.opt.message },
    cg_iterations: st.cgIters,
  };
}

/** Whole refit in one call — tests and small data only. */
export function fitAll(matches: readonly Match[], cfg: PulseConfig): FitResult {
  const prep = prepare(matches, cfg);
  const st = startJob(prep);
  advance(st, prep, cfg);
  return result(st, prep);
}

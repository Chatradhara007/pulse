/**
 * Resumable L-BFGS, standing in for scipy's L-BFGS-B (no bounds are used in
 * model.py, so plain L-BFGS is the same method).
 *
 * Settings mirror model.py's call:
 *   maxcor 10 (scipy default), maxiter 4000, ftol 1e-12, gtol 1e-9,
 *   strong-Wolfe line search with c1 = 1e-3, c2 = 0.9 (scipy's dcsrch).
 *
 * `run` works until a deadline and returns; the whole state is plain typed
 * arrays so it can be saved between Edge Function invocations.
 */

export type FG = (x: Float64Array, g: Float64Array) => number;

export interface LbfgsState {
  x: Float64Array;
  f: number;
  g: Float64Array;
  S: Float64Array[]; // s_k = x_{k+1} - x_k   (newest last)
  Y: Float64Array[]; // y_k = g_{k+1} - g_k
  iter: number;
  evals: number;
  done: boolean;
  message: string;
}

const M_CORR = 10;
const MAX_ITER = 4000;
const FTOL = 1e-12;
const GTOL = 1e-9;
const C1 = 1e-3;
const C2 = 0.9;

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function maxAbs(a: Float64Array): number {
  let m = 0;
  for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v; }
  return m;
}

export function lbfgsInit(x0: Float64Array, fg: FG): LbfgsState {
  const g = new Float64Array(x0.length);
  const x = Float64Array.from(x0);
  const f = fg(x, g);
  const st: LbfgsState = { x, f, g, S: [], Y: [], iter: 0, evals: 1, done: false, message: "" };
  if (maxAbs(g) <= GTOL) { st.done = true; st.message = "gradient below gtol at start"; }
  return st;
}

/** Two-loop recursion: d = -H_k g. */
function direction(st: LbfgsState): Float64Array {
  const q = Float64Array.from(st.g);
  const k = st.S.length;
  const alpha = new Float64Array(k);
  const rho = new Float64Array(k);
  for (let i = k - 1; i >= 0; i--) {
    rho[i] = 1 / dot(st.Y[i], st.S[i]);
    alpha[i] = rho[i] * dot(st.S[i], q);
    const y = st.Y[i];
    for (let j = 0; j < q.length; j++) q[j] -= alpha[i] * y[j];
  }
  if (k > 0) {
    const gammaK = dot(st.S[k - 1], st.Y[k - 1]) / dot(st.Y[k - 1], st.Y[k - 1]);
    for (let j = 0; j < q.length; j++) q[j] *= gammaK;
  }
  for (let i = 0; i < k; i++) {
    const beta = rho[i] * dot(st.Y[i], q);
    const s = st.S[i];
    for (let j = 0; j < q.length; j++) q[j] += s[j] * (alpha[i] - beta);
  }
  for (let j = 0; j < q.length; j++) q[j] = -q[j];
  return q;
}

interface LSResult { step: number; f: number; g: Float64Array; x: Float64Array; ok: boolean; evals: number }

/** Strong-Wolfe line search (Nocedal & Wright, Alg. 3.5 / 3.6). */
function lineSearch(fg: FG, x: Float64Array, f0: number, g0: Float64Array, d: Float64Array, step0: number): LSResult {
  const n = x.length;
  const dg0 = dot(g0, d);
  let evals = 0;
  const at = (a: number) => {
    const xn = new Float64Array(n);
    for (let i = 0; i < n; i++) xn[i] = x[i] + a * d[i];
    const gn = new Float64Array(n);
    const fn = fg(xn, gn);
    evals++;
    return { a, f: fn, g: gn, x: xn, dg: dot(gn, d) };
  };

  const zoom = (lo: ReturnType<typeof at>, hi: ReturnType<typeof at>): LSResult => {
    for (let k = 0; k < 40; k++) {
      // cubic interpolation, safeguarded towards bisection
      const d1 = lo.dg + hi.dg - 3 * (lo.f - hi.f) / (lo.a - hi.a);
      const disc = d1 * d1 - lo.dg * hi.dg;
      let a = (lo.a + hi.a) / 2;
      if (disc >= 0) {
        const d2 = Math.sign(hi.a - lo.a) * Math.sqrt(disc);
        const c = hi.a - (hi.a - lo.a) * (hi.dg + d2 - d1) / (hi.dg - lo.dg + 2 * d2);
        const loB = Math.min(lo.a, hi.a), hiB = Math.max(lo.a, hi.a);
        const margin = 0.1 * (hiB - loB);
        if (Number.isFinite(c) && c > loB + margin && c < hiB - margin) a = c;
      }
      const t = at(a);
      if (t.f > f0 + C1 * a * dg0 || t.f >= lo.f) {
        hi = t;
      } else {
        if (Math.abs(t.dg) <= -C2 * dg0) return { step: a, f: t.f, g: t.g, x: t.x, ok: true, evals };
        if (t.dg * (hi.a - lo.a) >= 0) hi = lo;
        lo = t;
      }
      if (Math.abs(hi.a - lo.a) < 1e-16) break;
    }
    return { step: lo.a, f: lo.f, g: lo.g, x: lo.x, ok: lo.a > 0, evals };
  };

  let prev = { a: 0, f: f0, g: g0, x, dg: dg0 };
  let a = step0;
  for (let k = 0; k < 40; k++) {
    const t = at(a);
    if (t.f > f0 + C1 * a * dg0 || (k > 0 && t.f >= prev.f)) return zoom(prev, t);
    if (Math.abs(t.dg) <= -C2 * dg0) return { step: a, f: t.f, g: t.g, x: t.x, ok: true, evals };
    if (t.dg >= 0) return zoom(t, prev);
    prev = t;
    a *= 2;
  }
  return { step: prev.a, f: prev.f, g: prev.g, x: prev.x, ok: prev.a > 0, evals };
}

/** Iterate until converged or `deadline` (performance.now() ms) passes. */
export function lbfgsRun(st: LbfgsState, fg: FG, deadline = Infinity): LbfgsState {
  while (!st.done && performance.now() < deadline) {
    if (st.iter >= MAX_ITER) { st.done = true; st.message = "max iterations"; break; }
    let d = direction(st);
    if (dot(d, st.g) >= 0) {
      // not a descent direction: drop the memory and use steepest descent
      st.S = []; st.Y = [];
      d = direction(st);
    }
    let gnorm = 0;
    for (let i = 0; i < st.g.length; i++) gnorm += st.g[i] * st.g[i];
    const step0 = st.iter === 0 ? Math.min(1, 1 / Math.sqrt(gnorm)) : 1;
    const ls = lineSearch(fg, st.x, st.f, st.g, d, step0);
    st.evals += ls.evals;
    if (!ls.ok) { st.done = true; st.message = "line search failed"; break; }

    const s = new Float64Array(st.x.length);
    const y = new Float64Array(st.x.length);
    for (let i = 0; i < s.length; i++) { s[i] = ls.x[i] - st.x[i]; y[i] = ls.g[i] - st.g[i]; }
    const fOld = st.f;
    st.x = ls.x; st.f = ls.f; st.g = ls.g; st.iter++;
    if (dot(s, y) > 1e-10 * dot(y, y)) {
      st.S.push(s); st.Y.push(y);
      if (st.S.length > M_CORR) { st.S.shift(); st.Y.shift(); }
    }
    if ((fOld - st.f) / Math.max(Math.abs(fOld), Math.abs(st.f), 1) <= FTOL) {
      st.done = true; st.message = "relative reduction below ftol";
    } else if (maxAbs(st.g) <= GTOL) {
      st.done = true; st.message = "gradient below gtol";
    }
  }
  return st;
}

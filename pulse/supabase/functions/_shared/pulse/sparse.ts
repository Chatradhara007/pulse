/**
 * Sparse Gauss-Newton Hessian and a preconditioned conjugate-gradient solver.
 *
 * model.py builds the Hessian densely and inverts it (np.linalg.inv). At
 * Hyderabad scale that is an ~8,600 x 8,600 matrix: 590 MB, far over the
 * 256 MB Edge Function cap. The matrix is >99.8% zeros, so here it is stored
 * in CSR form and only the pieces of the inverse the product needs are solved
 * for. The numbers are the same; only the storage differs.
 */

import type { Prep, PulseConfig } from "./model.ts";

export interface CSR {
  n: number;
  rowPtr: Int32Array;
  col: Int32Array;
  val: Float64Array;
  diag: Float64Array;
}

/** Gauss-Newton Hessian of the negative log posterior (mirrors _hessian),
 *  plus the 1e-9 ridge model.py adds before inverting. */
export function buildHessian(x: Float64Array, prep: Prep, cfg: PulseConfig): CSR {
  const n = prep.size;
  const M = prep.gamesA.length;
  const E = prep.ei.length;
  const P = prep.i0.length;
  const cap = 16 * M + 4 * E + 4 * P + n;
  const rows = new Int32Array(cap);
  const cols = new Int32Array(cap);
  const vals = new Float64Array(cap);
  let t = 0;
  const add = (r: number, c: number, v: number) => {
    rows[t] = r; cols[t] = c; vals[t] = v; t++;
  };

  const gam = cfg.gamma, eps = cfg.smooth_eps;
  const { idx, nGames } = prep;
  const ii = new Int32Array(4);
  const J = new Float64Array(4);
  for (let k = 0; k < M; k++) {
    for (let s = 0; s < 4; s++) ii[s] = idx[4 * k + s];
    const t1 = x[ii[0]], t2 = x[ii[1]], t3 = x[ii[2]], t4 = x[ii[3]];
    const uA = t1 - t2, uB = t3 - t4;
    const sA = Math.sqrt(uA * uA + eps * eps), sB = Math.sqrt(uB * uB + eps * eps);
    const d = (0.5 * (t1 + t2) - gam * sA) - (0.5 * (t3 + t4) - gam * sB);
    const dc = d < -30 ? -30 : d > 30 ? 30 : d;
    const p = 1.0 / (1.0 + Math.exp(-dc));
    const w = nGames[k] * p * (1 - p);
    const dA = uA / sA, dB = uB / sB;
    J[0] = 0.5 - gam * dA;
    J[1] = 0.5 + gam * dA;
    J[2] = -(0.5 - gam * dB);
    J[3] = -(0.5 + gam * dB);
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) add(ii[a], ii[b], w * J[a] * J[b]);
  }

  const link = (a: number, b: number, pr: number) => {
    add(a, a, pr); add(b, b, pr); add(a, b, -pr); add(b, a, -pr);
  };
  for (let e = 0; e < E; e++) link(prep.ei[e], prep.ej[e], prep.eprec[e]);
  const inv = 1.0 / (cfg.prior_sd * cfg.prior_sd);
  for (let i = 0; i < P; i++) link(prep.i0[i], prep.ic[i], inv);

  const cinv = 1.0 / (cfg.category_prior_sd * cfg.category_prior_sd);
  for (let r = 0; r < n; r++) add(r, r, 1e-9 + (r >= prep.catOffset ? cinv : 0));

  return toCSR(n, rows.subarray(0, t), cols.subarray(0, t), vals.subarray(0, t));
}

/** Sum duplicate (row, col) triplets into CSR. Counting sort by row, then by
 *  column within each row — linear time, no comparator sort of 150k items. */
function toCSR(n: number, rows: Int32Array, cols: Int32Array, vals: Float64Array): CSR {
  const T = rows.length;
  const count = new Int32Array(n + 1);
  for (let k = 0; k < T; k++) count[rows[k] + 1]++;
  for (let r = 0; r < n; r++) count[r + 1] += count[r];
  const byRowCol = new Int32Array(T);
  const byRowVal = new Float64Array(T);
  const fill = count.slice();
  for (let k = 0; k < T; k++) {
    const pos = fill[rows[k]]++;
    byRowCol[pos] = cols[k];
    byRowVal[pos] = vals[k];
  }

  const rowPtr = new Int32Array(n + 1);
  const outCol: number[] = [];
  const outVal: number[] = [];
  const acc = new Float64Array(n);
  const seen = new Int32Array(n).fill(-1);
  const diag = new Float64Array(n);
  for (let r = 0; r < n; r++) {
    const touched: number[] = [];
    for (let k = count[r]; k < count[r + 1]; k++) {
      const c = byRowCol[k];
      if (seen[c] !== r) { seen[c] = r; acc[c] = 0; touched.push(c); }
      acc[c] += byRowVal[k];
    }
    touched.sort((a, b) => a - b);
    for (const c of touched) {
      outCol.push(c);
      outVal.push(acc[c]);
      if (c === r) diag[r] = acc[c];
    }
    rowPtr[r + 1] = outCol.length;
  }
  return { n, rowPtr, col: Int32Array.from(outCol), val: Float64Array.from(outVal), diag };
}

export function matvec(A: CSR, v: Float64Array, out: Float64Array): void {
  const { n, rowPtr, col, val } = A;
  for (let r = 0; r < n; r++) {
    let s = 0;
    for (let k = rowPtr[r]; k < rowPtr[r + 1]; k++) s += val[k] * v[col[k]];
    out[r] = s;
  }
}

/** Jacobi-preconditioned CG for SPD A. Returns iterations used. */
export function pcg(
  A: CSR, b: Float64Array, x: Float64Array, tol = 1e-10, maxIter = 5000,
): number {
  const n = A.n;
  const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), Ap = new Float64Array(n);
  matvec(A, x, Ap);
  let bnorm = 0;
  for (let i = 0; i < n; i++) { r[i] = b[i] - Ap[i]; bnorm += b[i] * b[i]; }
  bnorm = Math.sqrt(bnorm) || 1;
  let rz = 0;
  for (let i = 0; i < n; i++) { z[i] = r[i] / A.diag[i]; p[i] = z[i]; rz += r[i] * z[i]; }
  for (let it = 0; it < maxIter; it++) {
    let rn = 0;
    for (let i = 0; i < n; i++) rn += r[i] * r[i];
    if (Math.sqrt(rn) <= tol * bnorm) return it;
    matvec(A, p, Ap);
    let pAp = 0;
    for (let i = 0; i < n; i++) pAp += p[i] * Ap[i];
    const alpha = rz / pAp;
    let rzNew = 0;
    for (let i = 0; i < n; i++) {
      x[i] += alpha * p[i];
      r[i] -= alpha * Ap[i];
      z[i] = r[i] / A.diag[i];
      rzNew += r[i] * z[i];
    }
    const beta = rzNew / rz;
    rz = rzNew;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
  }
  return maxIter;
}

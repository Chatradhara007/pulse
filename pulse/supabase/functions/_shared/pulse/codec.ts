/**
 * Binary save/restore of a JobState between Edge Function invocations.
 *
 * Layout: [u32 header length][header JSON][pad to 8][Float64 arrays...]
 * The header records the array lengths; arrays follow in a fixed order.
 */

import type { JobState } from "./fit.ts";

const VERSION = 1;

export function encodeState(st: JobState): Uint8Array {
  const opt = st.opt;
  const header = {
    v: VERSION,
    phase: st.phase,
    nextPlayer: st.nextPlayer,
    cgIters: st.cgIters,
    P: st.q.length,
    hasXc: st.xc !== null,
    xcLen: st.xc?.length ?? 0,
    opt: opt && {
      f: opt.f, iter: opt.iter, evals: opt.evals, done: opt.done, message: opt.message,
      n: opt.x.length, nS: opt.S.length,
    },
  };
  const arrays: Float64Array[] = [];
  if (opt) arrays.push(opt.x, opt.g, ...opt.S, ...opt.Y);
  if (st.xc) arrays.push(st.xc);
  arrays.push(st.q, st.cross, Float64Array.from(st.mainPartner));

  const hdr = new TextEncoder().encode(JSON.stringify(header));
  const hdrEnd = 4 + hdr.length;
  const dataStart = Math.ceil(hdrEnd / 8) * 8;
  const total = dataStart + arrays.reduce((s, a) => s + a.byteLength, 0);
  const buf = new Uint8Array(total);
  new DataView(buf.buffer).setUint32(0, hdr.length, true);
  buf.set(hdr, 4);
  let off = dataStart;
  for (const a of arrays) {
    buf.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), off);
    off += a.byteLength;
  }
  return buf;
}

export function decodeState(buf: Uint8Array): JobState {
  // copy so the Float64 views are 8-byte aligned regardless of the source
  const bytes = new Uint8Array(buf.length);
  bytes.set(buf);
  const hlen = new DataView(bytes.buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + hlen)));
  if (header.v !== VERSION) throw new Error(`unknown job state version ${header.v}`);
  let off = Math.ceil((4 + hlen) / 8) * 8;
  const take = (n: number) => {
    const a = new Float64Array(bytes.buffer, off, n);
    off += n * 8;
    return Float64Array.from(a);
  };

  let opt: JobState["opt"] = null;
  if (header.opt) {
    const n = header.opt.n;
    const x = take(n), g = take(n);
    const S = Array.from({ length: header.opt.nS }, () => take(n));
    const Y = Array.from({ length: header.opt.nS }, () => take(n));
    opt = {
      x, g, S, Y, f: header.opt.f, iter: header.opt.iter, evals: header.opt.evals,
      done: header.opt.done, message: header.opt.message,
    };
  }
  const xc = header.hasXc ? take(header.xcLen) : null;
  const P = header.P;
  const q = take(P), cross = take(P);
  const mainPartner = Int32Array.from(take(P));
  return { phase: header.phase, opt, xc, nextPlayer: header.nextPlayer, q, cross, mainPartner, cgIters: header.cgIters };
}

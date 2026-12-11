/**
 * Parity gate: the TypeScript engine must reproduce the Python engine.
 *
 *   node tools/parity/check.ts [small medium large] [--chunked]
 *
 * --chunked runs the refit the way production does: short steps against a
 * 1 s deadline, saving and restoring the job state between steps (as the
 * Edge Function does), reporting how many steps it took and the longest one.
 * Exits non-zero if any tolerance is exceeded.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeConfig, type Match, prepare } from "../../supabase/functions/_shared/pulse/model.ts";
import { advance, type JobState, result, startJob } from "../../supabase/functions/_shared/pulse/fit.ts";
import { decodeState, encodeState } from "../../supabase/functions/_shared/pulse/codec.ts";

const TOL_RATING = 0.0005; // PULSE points
const TOL_SD = 0.005; // PULSE points
const STEP_BUDGET_MS = 1000; // production step budget; leaves ~1 s of the 2 s CPU cap spare

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const chunked = args.includes("--chunked");
const names = args.filter((a) => !a.startsWith("--"));
let failed = false;

for (const name of names.length ? names : ["small", "medium"]) {
  const fx = JSON.parse(readFileSync(join(here, "fixtures", `${name}.json`), "utf8"));
  const cfg = makeConfig(fx.config);
  const matches: Match[] = fx.matches;

  const t0 = performance.now();
  const prep = prepare(matches, cfg);
  let st: JobState = startJob(prep);
  // Supabase caps CPU time, not wall time, so measure both: on a busy or
  // sleeping laptop wall time can be many times the CPU actually used.
  let steps = 0, longest = 0, longestCpu = 0;
  while (st.phase !== "done") {
    const s0 = performance.now();
    const c0 = process.cpuUsage();
    advance(st, prep, cfg, chunked ? s0 + STEP_BUDGET_MS : Infinity);
    const cpu = process.cpuUsage(c0);
    longest = Math.max(longest, performance.now() - s0);
    longestCpu = Math.max(longestCpu, (cpu.user + cpu.system) / 1000);
    steps++;
    // production saves the state to Storage between steps: round-trip it
    if (chunked) st = decodeState(encodeState(st));
  }
  const res = result(st, prep);
  const secs = (performance.now() - t0) / 1000;

  const exp = fx.expected.players;
  let worstR = 0, worstSd = 0, worstH = 0, whoR = "", whoSd = "";
  for (const p of res.players) {
    const e = exp[p.player];
    if (!e) { console.log(`  ${p.player} missing from Python output`); failed = true; continue; }
    const dr = Math.abs(p.rating - e.rating);
    const ds = Math.abs(p.sd - e.sd);
    if (dr > worstR) { worstR = dr; whoR = p.player; }
    if (ds > worstSd) { worstSd = ds; whoSd = p.player; }
    p.history.forEach(([, v], k) => (worstH = Math.max(worstH, Math.abs(v - e.history[k][1]))));
  }
  let worstCat = 0;
  for (const [c, v] of Object.entries(res.category_means)) {
    worstCat = Math.max(worstCat, Math.abs(v - fx.expected.category_means[c]));
  }
  const countOk = res.players.length === Object.keys(exp).length;
  const ok = countOk && worstR <= TOL_RATING && worstH <= TOL_RATING &&
    worstCat <= TOL_RATING && worstSd <= TOL_SD;
  failed ||= !ok;

  console.log(`${ok ? "PASS" : "FAIL"}  ${name}: ${res.players.length} players, ${matches.length} matches, ` +
    `${prep.nNodes} nodes`);
  console.log(`      rating   max diff ${worstR.toExponential(2)} (${whoR})   tol ${TOL_RATING}`);
  console.log(`      history  max diff ${worstH.toExponential(2)}`);
  console.log(`      cat mean max diff ${worstCat.toExponential(2)}`);
  console.log(`      sd       max diff ${worstSd.toExponential(2)} (${whoSd})   tol ${TOL_SD}`);
  console.log(`      TS ${secs.toFixed(1)}s vs Python ${fx.python_fit_seconds}s · optimiser ` +
    `${res.optimiser.iterations} it (${res.optimiser.message}) · CG ${res.cg_iterations} it` +
    (chunked ? ` · ${steps} steps, longest ${longest.toFixed(0)} ms wall / ` +
      `${longestCpu.toFixed(0)} ms CPU` : ""));
  if (chunked && longestCpu > 2000) {
    console.log("      FAIL  a step used more than the 2 s Edge Function CPU cap");
    failed = true;
  }
}

process.exit(failed ? 1 : 0);

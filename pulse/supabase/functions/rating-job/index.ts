/**
 * rating-job — runs a PULSE refit inside Supabase, one ~1 s step per call.
 *
 * Driven by the database (pg_cron tick + a trigger on new runs) and by
 * chaining itself after each step. A lease in rating_runs guarantees only one
 * step runs at a time. State lives in Storage (bucket rating-jobs) between steps.
 *
 * Nothing here decides a rating: it fits the match record the database
 * exposes in rating_matches_v and writes the whole result as one run.
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { makeConfig, type Match, prepare } from "../_shared/pulse/model.ts";
import { advance, ENGINE_VERSION, type FitResult, type JobState, result, startJob } from "../_shared/pulse/fit.ts";
import { decodeState, encodeState } from "../_shared/pulse/codec.ts";
import { connectivity, sandbaggingFlags } from "../_shared/pulse/conductor.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

// Engine work per call. The rest of the 2 s CPU cap covers loading matches,
// decoding/encoding state and writing results (~150-300 ms at 1,000 players).
const STEP_BUDGET_MS = 700;
const PAGE = 1000;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const JOB_SECRET = Deno.env.get("JOB_SECRET");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface Loaded {
  matches: Match[];
  signature: string;
  epoch: string | null;
}

/** All rated matches, in a stable order, with days counted from the first. */
async function loadMatches(db: SupabaseClient): Promise<Loaded> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("rating_matches_v")
      .select("id, tournament_id, played_on, category, stage, a1, a2, b1, b2, games_a, games_b")
      .order("played_on").order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`loading matches: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  if (rows.length === 0) return { matches: [], signature: "empty", epoch: null };
  const epoch = rows[0].played_on as string;
  const t0 = Date.parse(epoch);
  const matches = rows.map((r) => ({
    tournament_id: r.tournament_id as string,
    day: Math.round((Date.parse(r.played_on as string) - t0) / 86_400_000),
    category: r.category as string,
    team_a: [r.a1, r.a2] as [string, string],
    team_b: [r.b1, r.b2] as [string, string],
    games_a: r.games_a as number,
    games_b: r.games_b as number,
    stage: r.stage as string,
  }));
  // FNV-1a over the match record: if it changes mid-run, the run restarts
  let h = 0x811c9dc5;
  for (const r of rows) {
    const s = `${r.id}|${r.a1}|${r.a2}|${r.b1}|${r.b2}|${r.games_a}|${r.games_b}|${r.played_on}|${r.category};`;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  }
  return { matches, signature: `${rows.length}:${h.toString(16)}`, epoch };
}

async function insertChunked(db: SupabaseClient, table: string, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += PAGE) {
    const { error } = await db.from(table).insert(rows.slice(i, i + PAGE));
    if (error) throw new Error(`writing ${table}: ${error.message}`);
  }
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

function addDays(epoch: string, days: number): string {
  const d = new Date(Date.parse(epoch) + days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

async function writeResults(db: SupabaseClient, runId: number, fit: FitResult, epoch: string) {
  // idempotent: a retried final step rewrites the same run
  for (const t of ["player_ratings", "rating_history", "sandbag_flags"]) {
    const { error } = await db.from(t).delete().eq("run_id", runId);
    if (error) throw new Error(`clearing ${t}: ${error.message}`);
  }
  await insertChunked(db, "player_ratings", fit.players.map((p) => ({
    run_id: runId, player_id: p.player, rating: r3(p.rating), sd: r3(p.sd), seedable: p.seedable,
    n_matches: p.n_matches, n_partners: p.n_partners, entry_category: p.entry_category,
    main_partner: p.main_partner, partner_corr: r3(p.partner_corr),
  })));
  await insertChunked(db, "rating_history", fit.players.flatMap((p) =>
    p.history.map(([day, v]) => ({ run_id: runId, player_id: p.player, day: addDays(epoch, day), rating: r3(v) }))));
  await insertChunked(db, "sandbag_flags", sandbaggingFlags(fit).map((f) => ({
    run_id: runId, player_id: f.player, rating: r3(f.rating), entered: f.entered,
    belongs_at: f.belongs_at, excess: r3(f.excess),
  })));
}

const BUCKET = "rating-jobs";
const statePath = (runId: number) => `run-${runId}.bin`;

/** One step of a run. Each step does ONE of: engine work (~STEP_BUDGET_MS of
 *  CPU), or writing the finished results. State is saved to Storage between
 *  steps as raw bytes (no encoding cost). */
async function step(db: SupabaseClient): Promise<Record<string, unknown>> {
  const { data: claimed, error } = await db.rpc("claim_rating_step");
  if (error) throw new Error(`claim: ${error.message}`);
  const run = claimed?.[0];
  if (!run) return { idle: true };

  const release = async (phase: string, err: string | null = null, fatal = false) => {
    const { error } = await db.rpc("release_rating_step", { p_run: run.id, p_phase: phase, p_error: err, p_fatal: fatal });
    if (error) console.error("release failed", error.message);
  };
  const t = { start: performance.now(), load: 0, engine: 0, save: 0, write: 0 };

  try {
    const { matches, signature, epoch } = await loadMatches(db);
    if (matches.length < 4) {
      await release("failed", "Fewer than 4 recognised matches — nothing to rate yet.", true);
      return { run: run.id, failed: "too few matches" };
    }
    const cfg = makeConfig({ gamma: Number(run.gamma), tau: Number(run.tau) });
    const prep = prepare(matches, cfg);

    let st: JobState | null = null;
    if (run.match_signature === signature) {
      const { data: blob } = await db.storage.from(BUCKET).download(statePath(run.id));
      if (blob) st = decodeState(new Uint8Array(await blob.arrayBuffer()));
    }
    st ??= startJob(prep);   // first step, or the record changed mid-run: start over
    t.load = performance.now() - t.start;

    if (st.phase === "done") {
      // results step: no engine work, just write and publish
      const w0 = performance.now();
      const fit = result(st, prep);
      const conn = connectivity(matches);
      await writeResults(db, run.id, fit, epoch!);
      const { error: uerr } = await db.from("rating_runs").update({
        engine_version: ENGINE_VERSION, n_matches: matches.length, n_players: fit.players.length,
        components: conn.components, optimiser: fit.optimiser, match_signature: signature,
      }).eq("id", run.id);
      if (uerr) throw new Error(`run update: ${uerr.message}`);
      t.write = performance.now() - w0;
      await release("done");
      const { error: perr } = await db.rpc("publish_rating_run", { p_run: run.id });
      if (perr) throw new Error(`publish: ${perr.message}`);
      await db.storage.from(BUCKET).remove([statePath(run.id)]);
      console.log(`rating-job run ${run.id} published: load ${t.load.toFixed(0)} ms, write ${t.write.toFixed(0)} ms`);
      return { run: run.id, done: true, players: fit.players.length };
    }

    const e0 = performance.now();
    advance(st, prep, cfg, e0 + STEP_BUDGET_MS);
    t.engine = performance.now() - e0;

    const s0 = performance.now();
    const { error: serr } = await db.storage.from(BUCKET).upload(statePath(run.id), encodeState(st), {
      upsert: true, contentType: "application/octet-stream",
    });
    if (serr) throw new Error(`saving state: ${serr.message}`);
    t.save = performance.now() - s0;
    if (run.match_signature !== signature) {
      await db.from("rating_runs").update({ match_signature: signature, n_matches: matches.length }).eq("id", run.id);
    }
    await release(st.phase);
    console.log(`rating-job run ${run.id} ${st.phase} ${st.nextPlayer}/${prep.players.length}: ` +
      `load ${t.load.toFixed(0)} ms, engine ${t.engine.toFixed(0)} ms, save ${t.save.toFixed(0)} ms`);
    return { run: run.id, phase: st.phase, progress: `${st.nextPlayer}/${prep.players.length}`, more: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("rating-job step failed (will retry on the next tick)", msg);
    await release("retry", msg);
    // no immediate chain: the 10 s cron tick retries, so 5 attempts span ~50 s
    // and a briefly unavailable service (e.g. Storage restarting) can recover
    return { run: run.id, failed: msg };
  }
}

Deno.serve(async (req) => {
  if (!JOB_SECRET || req.headers.get("x-job-secret") !== JOB_SECRET) {
    return json({ error: "forbidden" }, 403);
  }
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const out = await step(db);
  if (out.more) {
    // chain the next step now instead of waiting for the 10 s tick
    EdgeRuntime.waitUntil(fetch(`${SUPABASE_URL}/functions/v1/rating-job`, {
      method: "POST", headers: { "x-job-secret": JOB_SECRET, "Content-Type": "application/json" }, body: "{}",
    }).catch((e) => console.error("chain failed", e)));
  }
  return json(out);
});

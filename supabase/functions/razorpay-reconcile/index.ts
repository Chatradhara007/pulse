/**
 * razorpay-reconcile: asks Razorpay whether a checkout was paid, and switches
 * the plan on if it was. The safety net for when the webhook message is lost,
 * rejected or never sent, so a host who paid always gets access.
 *
 * Called two ways:
 *  - by the database every 5 minutes (pg_cron → invoke_function, x-job-secret):
 *    checks the recent unpaid checkouts that are due (reconcile_due_checkouts);
 *  - by the "done" page the host returns to after paying, with the host's own
 *    login, for that one checkout (at most once every 10 seconds).
 *
 * Trusts only Razorpay's API, read with the secret key: the payment link must
 * say paid and the payment must be captured. Amount and duplicates are checked
 * again in activate_host_subscription.
 *
 * Secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET (same keys as the website),
 * JOB_SECRET (already used by send-email).
 */

import { createClient } from "npm:@supabase/supabase-js@2";
import { fromUnix, isUuid, settlePayment } from "../_shared/payments.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const JOB_SECRET = Deno.env.get("JOB_SECRET");
const KEY_ID = Deno.env.get("RAZORPAY_KEY_ID");
const KEY_SECRET = Deno.env.get("RAZORPAY_KEY_SECRET");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type App = { id: string; status: string; payment_link_id: string | null };
type Payment = { id: string; status: string; amount: number; currency: string; created_at: number };

async function razorpay<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1/${path}`, {
    headers: { Authorization: `Basic ${btoa(`${KEY_ID}:${KEY_SECRET}`)}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`razorpay ${path} → ${res.status} ${(await res.text()).slice(0, 200)}`);
  return await res.json() as T;
}

// deno-lint-ignore no-explicit-any
async function check(db: any, app: App) {
  await db.from("host_applications").update({ last_reconciled_at: new Date().toISOString() }).eq("id", app.id);
  if (!app.payment_link_id) return { application: app.id, result: "no payment link" };

  const link = await razorpay<{ status: string; reference_id?: string; payments?: { payment_id: string; status: string }[] }>(
    `payment_links/${app.payment_link_id}`);
  if (link.reference_id !== app.id) return { application: app.id, result: "link belongs to another checkout" };
  if (link.status !== "paid") return { application: app.id, result: `link ${link.status}` };

  const results = [];
  for (const p of (link.payments ?? []).filter((x) => x.status === "captured")) {
    const pay = await razorpay<Payment>(`payments/${p.payment_id}`);   // the authoritative amount and time
    if (pay.status !== "captured") continue;
    if (pay.currency !== "INR") { results.push({ payment: pay.id, result: `currency ${pay.currency}` }); continue; }
    const r = await settlePayment(db, app.id, pay.id, pay.amount, fromUnix(pay.created_at), "reconcile");
    results.push({ payment: pay.id, result: r.status });
  }
  return { application: app.id, result: results.length ? results : "paid, but no captured payment yet" };
}

Deno.serve(async (req) => {
  if (!KEY_ID || !KEY_SECRET) return json({ error: "RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set" }, 500);
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // 1) the scheduled sweep
  if (JOB_SECRET && req.headers.get("x-job-secret") === JOB_SECRET) {
    const { data: due, error } = await db.rpc("reconcile_due_checkouts", { p_limit: 50 });
    if (error) return json({ error: error.message }, 500);
    const out = [];
    for (const app of (due ?? []) as App[]) {
      try { out.push(await check(db, app)); }
      catch (e) { out.push({ application: app.id, error: e instanceof Error ? e.message : String(e) }); }
    }
    return json({ checked: out.length, results: out });
  }

  // 2) a signed-in host asking about their own checkout
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!who?.user) return json({ error: "sign in first" }, 401);

  let body: { application_id?: unknown } = {};
  try { body = await req.json(); } catch { /* empty body */ }
  if (!isUuid(body.application_id)) return json({ error: "application_id required" }, 400);

  const { data: app } = await db.from("host_applications")
    .select("id, status, payment_link_id, last_reconciled_at")
    .eq("id", body.application_id).eq("user_id", who.user.id).maybeSingle();
  if (!app) return json({ error: "checkout not found" }, 404);
  if (app.status !== "pending") return json({ application: app.id, result: app.status });
  if (app.last_reconciled_at && Date.now() - Date.parse(app.last_reconciled_at) < 10_000) {
    return json({ application: app.id, result: "checked moments ago" });
  }
  try {
    return json(await check(db, app));
  } catch (e) {
    console.error("reconcile failed", app.id, e instanceof Error ? e.message : e);
    return json({ application: app.id, error: "could not reach Razorpay, will retry" }, 502);
  }
});

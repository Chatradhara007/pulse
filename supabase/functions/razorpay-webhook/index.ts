/**
 * razorpay-webhook: Razorpay calls this when a host-plan payment link is paid.
 *
 * One of the two ways a paid plan is granted; razorpay-reconcile (asking
 * Razorpay directly) is the other, for when this message is lost. The page the
 * buyer returns to proves nothing by itself. This checks Razorpay's signature on the raw body
 * (X-Razorpay-Signature = HMAC-SHA256(body, RAZORPAY_WEBHOOK_SECRET)) and then
 * calls activate_host_subscription, which also checks the amount and records
 * each payment id once (Razorpay retries are harmless).
 *
 * Razorpay dashboard → Webhooks: URL <project>/functions/v1/razorpay-webhook,
 * event "payment_link.paid", secret = RAZORPAY_WEBHOOK_SECRET.
 */

import { createClient } from "npm:@supabase/supabase-js@2";
import { fromUnix, isUuid, report, settlePayment } from "../_shared/payments.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// constant-time compare so the signature can't be guessed byte by byte
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  if (!WEBHOOK_SECRET) return json({ error: "RAZORPAY_WEBHOOK_SECRET is not set" }, 500);

  const raw = await req.text();
  const given = req.headers.get("x-razorpay-signature") ?? "";
  if (!same(await hmacHex(WEBHOOK_SECRET, raw), given)) return json({ error: "bad signature" }, 400);

  type Entity = Record<string, unknown>;
  let evt: { event?: string; payload?: Record<string, { entity?: Entity }> };
  try { evt = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }

  // From here on the message is genuinely from Razorpay. Answer 200 unless a
  // retry could help: Razorpay switches a webhook off after 24 hours of
  // failures, which would stop PULSE payments too.
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const event = evt.event ?? "";
  const pay = evt.payload?.payment?.entity ?? {};
  const payId = typeof pay.id === "string" ? pay.id : null;

  // Audit log, once per event id (Razorpay delivers at least once). A failure
  // here never blocks the payment itself.
  const eventId = req.headers.get("x-razorpay-event-id") ?? `${event}:${payId ?? "?"}:${Date.now()}`;
  const { error: logErr } = await db.from("razorpay_events")
    .upsert({ event_id: eventId, event, payment_id: payId, payload: evt }, { onConflict: "event_id", ignoreDuplicates: true });
  if (logErr) console.error("razorpay_events insert failed", logErr.message);

  let result: unknown;
  try {
    result = await handle(db, event, evt.payload ?? {}, pay, payId);
  } catch (e) {
    console.error("webhook: could not process", event, payId, e instanceof Error ? e.message : e);
    return json({ error: "temporary failure" }, 500);   // Razorpay retries; razorpay-reconcile also catches payments
  }
  await db.from("razorpay_events").update({ result }).eq("event_id", eventId);
  return json(result);
});

// deno-lint-ignore no-explicit-any
async function handle(db: any, event: string, payload: Record<string, { entity?: Record<string, unknown> }>, pay: Record<string, unknown>, payId: string | null) {
  if (event === "payment_link.paid") {
    const link = payload.payment_link?.entity ?? {};
    const application = link.reference_id;
    // PULSE links carry the checkout id in both places; anything else is another
    // site's payment link on the same Razorpay account.
    const notes = (link.notes ?? {}) as { application_id?: string };
    if (!isUuid(application) || notes.application_id !== application) return { ignored: "not a PULSE payment link" };

    if (!payId || typeof pay.amount !== "number") {
      await report(db, application, payId ?? "", "webhook: paid message without payment id or amount");
      return { status: "needs_admin", problem: "missing fields" };
    }
    if (pay.currency && pay.currency !== "INR") {
      await report(db, application, payId, `webhook: paid in ${pay.currency}, expected INR`);
      return { status: "needs_admin", problem: `unexpected currency ${pay.currency}` };
    }
    // Only captured money counts; an authorized payment is refunded by Razorpay
    // after 3 days if nobody captures it. razorpay-reconcile switches the plan on
    // once it is captured.
    if (pay.status && pay.status !== "captured") {
      await report(db, application, `${payId}:capture`, `webhook: payment ${payId} is "${pay.status}", not captured. Check Razorpay's capture settings (Payments → Capture), or capture it in the dashboard.`);
      return { status: "waiting_for_capture" };
    }
    return await settlePayment(db, application, payId, pay.amount, fromUnix(pay.created_at), "webhook");
  }

  if (!payId) return { ignored: event };
  const { data: sub } = await db.from("host_subscriptions").select("id, application_id, revoked_at").eq("payment_id", payId).maybeSingle();
  if (!sub) return { ignored: `${event}: no PULSE plan was bought with this payment` };

  if (event === "refund.processed") {
    const refund = payload.refund?.entity ?? {};
    const full = pay.refund_status === "full"
      || (typeof pay.amount_refunded === "number" && typeof pay.amount === "number" && pay.amount_refunded >= pay.amount);
    if (full) {
      await db.rpc("revoke_subscription_for_payment", { p_payment_id: payId });
      await report(db, sub.application_id, `${payId}:refund`, `Payment ${payId} was refunded in full, so the host plan was ended.`);
      return { status: "plan_revoked", reason: "full refund" };
    }
    await report(db, sub.application_id, `${payId}:refund:${refund.id ?? ""}`,
      `Payment ${payId} was partly refunded (₹${Number(refund.amount ?? 0) / 100}). The plan was kept; end it in /admin/hosts if needed.`);
    return { status: "admin_told", reason: "partial refund" };
  }
  if (event === "payment.dispute.created") {
    await report(db, sub.application_id, `${payId}:dispute`, `The buyer opened a dispute (chargeback) on payment ${payId}. Respond in the Razorpay dashboard; the plan stays on unless the dispute is lost.`);
    return { status: "admin_told", reason: "dispute opened" };
  }
  if (event === "payment.dispute.lost") {
    await db.rpc("revoke_subscription_for_payment", { p_payment_id: payId });
    await report(db, sub.application_id, `${payId}:dispute-lost`, `The dispute on payment ${payId} was lost and the money returned to the buyer, so the host plan was ended.`);
    return { status: "plan_revoked", reason: "dispute lost" };
  }
  return { ignored: event };
}

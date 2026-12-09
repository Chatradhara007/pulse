/**
 * razorpay-webhook: Razorpay calls this when a host-plan payment link is paid.
 *
 * The ONLY place a paid plan is granted. The page the buyer returns to after
 * paying proves nothing; this checks Razorpay's signature on the raw body
 * (X-Razorpay-Signature = HMAC-SHA256(body, RAZORPAY_WEBHOOK_SECRET)) and then
 * calls activate_host_subscription, which also checks the amount and records
 * each payment id once (Razorpay retries are harmless).
 *
 * Razorpay dashboard → Webhooks: URL <project>/functions/v1/razorpay-webhook,
 * event "payment_link.paid", secret = RAZORPAY_WEBHOOK_SECRET.
 */

import { createClient } from "npm:@supabase/supabase-js@2";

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

  let evt: {
    event?: string;
    payload?: {
      payment_link?: { entity?: { reference_id?: string } };
      payment?: { entity?: { id?: string; amount?: number; currency?: string } };
    };
  };
  try { evt = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }

  // Anything else is acknowledged so Razorpay stops retrying it.
  if (evt.event !== "payment_link.paid") return json({ ignored: evt.event ?? null });

  const application = evt.payload?.payment_link?.entity?.reference_id;
  const pay = evt.payload?.payment?.entity;
  if (!application || !pay?.id || typeof pay.amount !== "number") return json({ error: "missing fields" }, 400);
  if (pay.currency && pay.currency !== "INR") return json({ error: `unexpected currency ${pay.currency}` }, 400);

  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("activate_host_subscription", {
    p_application: application, p_payment_id: pay.id, p_amount_paise: pay.amount,
  });
  if (error) {
    console.error("activate_host_subscription failed", application, pay.id, error.message);
    // Wrong amount or unknown checkout won't fix itself on retry: acknowledge it
    // and leave it for an admin (/admin/hosts). Anything else: 500, Razorpay retries.
    if (error.code === "P0001") return json({ needs_admin: error.message });
    return json({ error: error.message }, 500);
  }
  return json(data);
});

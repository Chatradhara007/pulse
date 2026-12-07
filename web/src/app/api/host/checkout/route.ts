import { NextResponse } from "next/server";
import { originOf } from "@/lib/origin";
import { createClient } from "@/lib/supabase/server";

/**
 * Host details step → Razorpay. Saves the details (start_host_application,
 * which validates everything and runs as the signed-in user), then creates a
 * Razorpay Payment Link whose reference_id is that checkout's id. Access is
 * granted only by the razorpay-webhook function, never by this route or by
 * the page Razorpay sends the buyer back to.
 *
 * Env (server only): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET. Without them the
 * details are still saved and an admin can "Mark paid" from /admin/hosts.
 */
export async function POST(request: Request) {
  // Browser form posts only: refuse requests that come from another site.
  const origin = request.headers.get("origin");
  if (origin && origin !== originOf(request) && new URL(origin).host !== new URL(request.url).host) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  let b: Record<string, unknown>;
  try { b = await request.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }
  const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : "");

  const supabase = await createClient();
  const { data: appId, error } = await supabase.rpc("start_host_application", {
    p_plan: str("plan"), p_full_name: str("full_name"), p_phone: str("phone"), p_club: str("club"), p_city: str("city"),
    p_usual_venue: str("usual_venue"), p_gstin: str("gstin"), p_billing_name: str("billing_name"),
  });
  if (error || !appId) return NextResponse.json({ error: error?.message ?? "Couldn't save your details." }, { status: 400 });

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    return NextResponse.json({
      saved: true,
      error: "Online payment isn't switched on yet. Your details are saved, and the PULSE team will contact you to complete payment.",
    }, { status: 503 });
  }

  const { data: app } = await supabase.from("host_applications")
    .select("id, email, full_name, phone, amount_inr, plan_code").eq("id", appId).single();
  if (!app) return NextResponse.json({ error: "Checkout not found." }, { status: 404 });
  const { data: plan } = await supabase.from("host_plans").select("name").eq("code", app.plan_code).maybeSingle();
  const planName = plan?.name ?? app.plan_code;

  const res = await fetch("https://api.razorpay.com/v1/payment_links", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: app.amount_inr * 100,          // paise
      currency: "INR",
      accept_partial: false,
      reference_id: app.id,                  // the webhook maps the payment back to this checkout
      description: `PULSE host plan: ${planName}`,
      customer: { name: app.full_name, email: app.email, contact: app.phone },
      notify: { sms: false, email: false },  // PULSE sends its own confirmation
      reminder_enable: false,
      notes: { application_id: app.id, plan: app.plan_code },
      callback_url: `${originOf(request)}/host/register/done?app=${app.id}`,
      callback_method: "get",
    }),
  });
  const link = (await res.json().catch(() => null)) as { id?: string; short_url?: string; error?: { description?: string } } | null;
  if (!res.ok || !link?.id || !link.short_url) {
    console.error("razorpay payment_links failed", res.status, link?.error?.description);
    return NextResponse.json({ error: "Couldn't open the payment page. Please try again in a minute." }, { status: 502 });
  }

  const { error: attachErr } = await supabase.rpc("attach_payment_link", { p_application: app.id, p_link_id: link.id, p_url: link.short_url });
  if (attachErr) console.error("attach_payment_link failed", app.id, attachErr.message);   // informational only; payment still maps by reference_id
  return NextResponse.json({ url: link.short_url });
}

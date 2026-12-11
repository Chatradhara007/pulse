/**
 * send-email — drains public.email_outbox.
 *
 * Production: Resend (RESEND_API_KEY + EMAIL_FROM).
 * Local: the Mailpit inbox bundled with `supabase start` (MAILPIT_URL), so
 * nothing real is ever sent while testing.
 */

import { createClient } from "npm:@supabase/supabase-js@2";
import { render } from "./templates.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const JOB_SECRET = Deno.env.get("JOB_SECRET");
const SITE_URL = (Deno.env.get("SITE_URL") ?? "http://localhost:3000").replace(/\/$/, "");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const EMAIL_FROM = Deno.env.get("EMAIL_FROM") ?? "PULSE Padel <no-reply@pulse.test>";
const MAILPIT_URL = Deno.env.get("MAILPIT_URL");

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function deliver(to: string, subject: string, html: string, text: string): Promise<void> {
  if (RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, html, text }),
    });
    if (!res.ok) throw new Error(`resend ${res.status}: ${await res.text()}`);
    return;
  }
  if (MAILPIT_URL) {
    const m = EMAIL_FROM.match(/^(.*)<(.+)>$/);
    const res = await fetch(`${MAILPIT_URL}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: m ? { Name: m[1].trim(), Email: m[2].trim() } : { Email: EMAIL_FROM },
        To: [{ Email: to }], Subject: subject, HTML: html, Text: text,
      }),
    });
    if (!res.ok) throw new Error(`mailpit ${res.status}: ${await res.text()}`);
    return;
  }
  throw new Error("no email transport configured (set RESEND_API_KEY, or MAILPIT_URL locally)");
}

Deno.serve(async (req) => {
  if (!JOB_SECRET || req.headers.get("x-job-secret") !== JOB_SECRET) {
    return json({ error: "forbidden" }, 403);
  }
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const { data: batch, error } = await db.rpc("claim_emails", { p_limit: 20 });
  if (error) return json({ error: error.message }, 500);

  let sent = 0, failed = 0;
  for (const msg of batch ?? []) {
    try {
      const r = render(msg.template, msg.data ?? {}, SITE_URL);
      await deliver(msg.to_email, r.subject, r.html, r.text);
      await db.rpc("finish_email", { p_id: msg.id, p_ok: true, p_error: null });
      sent++;
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      console.error(`email ${msg.id} failed`, m);
      await db.rpc("finish_email", { p_id: msg.id, p_ok: false, p_error: m.slice(0, 500) });
      failed++;
    }
  }
  return json({ sent, failed });
});

import { redirect } from "next/navigation";
import { ButtonLink, Card, Icon, ICONS } from "@/components/ui";
import { getUserId, getWhoami } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { AutoRefresh } from "./auto-refresh";

export const metadata = { title: "Payment · Host on PULSE" };

/**
 * Razorpay sends the buyer back here. This page never grants anything: it only
 * shows what the webhook has done, and refreshes until the plan is active.
 */
export default async function HostDonePage({ searchParams }: PageProps<"/host/register/done">) {
  const sp = await searchParams;
  const appId = typeof sp.app === "string" ? sp.app : "";
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent(`/host/register/done?app=${appId}`)}`);
  const userId = (await getUserId()) ?? "";

  const supabase = await createClient();
  const { data: app } = appId
    ? await supabase.from("host_applications").select("id, status, plan_code, amount_inr")
        .eq("id", appId).eq("user_id", userId).maybeSingle()
    : { data: null };
  if (!app) redirect("/host/register");
  const { data: plan } = await supabase.from("host_plans").select("name").eq("code", app.plan_code).maybeSingle();
  const planName = plan?.name ?? app.plan_code;

  const { data: sub } = app.status === "paid"
    ? await supabase.from("host_subscriptions").select("tournament_quota, ends_at").eq("application_id", app.id).maybeSingle()
    : { data: null };
  // Razorpay adds this to the return URL; a hint only, never trusted for access
  const saysPaid = sp.razorpay_payment_link_status === "paid";

  return (
    <div className="mx-auto max-w-xl space-y-6 pt-4">
      {app.status === "paid" ? (
        <Card className="space-y-5 p-6 text-center md:p-8">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-ball text-[#0d0f11]"><Icon d={ICONS.check} className="h-7 w-7" /></span>
          <div className="space-y-2">
            <h1 className="text-[28px] font-bold leading-tight tracking-tight">You&apos;re a host.</h1>
            <p className="text-ink-2">
              Your <b className="text-ink">{planName}</b> plan is active
              {sub?.tournament_quota == null ? ": unlimited tournaments" : `: ${sub.tournament_quota} ${sub.tournament_quota === 1 ? "tournament" : "tournaments"}`}
              {sub?.ends_at ? `, until ${fmtDate(sub.ends_at)}.` : ", with no end date."} A confirmation is on its way to {me.email}.
            </p>
          </div>
          <ButtonLink href="/host/new" className="w-full rounded-full">Create your first tournament</ButtonLink>
        </Card>
      ) : (
        <Card className="space-y-5 p-6 text-center md:p-8">
          <span className="mx-auto block h-12 w-12 animate-pulse rounded-full bg-ball" aria-hidden />
          <div className="space-y-2">
            <h1 className="text-[26px] font-bold leading-tight tracking-tight">{saysPaid ? "Payment received. Switching on host access…" : "Waiting for your payment to confirm…"}</h1>
            <p className="text-ink-2">
              This usually takes a few seconds. This page updates by itself. You&apos;ll also get an email at {me.email} once
              your <b className="text-ink">{planName}</b> plan is active.
            </p>
          </div>
          <AutoRefresh />
          <p className="text-xs text-ink-3">
            Paid but still waiting after a few minutes? Write to PULSE with this reference: <span className="font-mono">{app.id}</span>
          </p>
        </Card>
      )}
    </div>
  );
}

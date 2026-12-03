import { redirect } from "next/navigation";
import { Card, Icon, ICONS, PageHeader } from "@/components/ui";
import { getUserId, getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { DetailsForm } from "./details-form";

export const metadata = { title: "Your details · Host on PULSE" };

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default async function HostDetailsPage({ searchParams }: PageProps<"/host/register/details">) {
  const sp = await searchParams;
  const code = typeof sp.plan === "string" ? sp.plan : "";
  const me = await getWhoami();
  if (!me.signed_in) redirect(`/login?next=${encodeURIComponent(`/host/register/details?plan=${code}`)}`);

  const supabase = await createClient();
  const userId = (await getUserId()) ?? "";
  const [{ data: plan }, { data: last }] = await Promise.all([
    supabase.from("host_plans").select("code, name, price_inr, tournament_quota, duration_days, billing, features")
      .eq("code", code).eq("active", true).maybeSingle(),
    // prefill from their last checkout, if any
    supabase.from("host_applications").select("full_name, phone, club, city, usual_venue, gstin, billing_name")
      .eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!plan) redirect("/host/register");

  const per = plan.billing === "event" ? "one event" : plan.billing === "monthly" ? "month" : "year";
  const what = plan.tournament_quota == null ? "Unlimited tournaments" : plan.tournament_quota === 1 ? "1 tournament" : `${plan.tournament_quota} tournaments`;
  const span = plan.duration_days == null ? "no end date" : `${plan.duration_days} days`;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader back={{ href: "/host/register", label: "All plans" }} title="Your details"
        sub="So players know who runs the event, and so your receipt is right." />

      <ol className="flex flex-wrap items-center gap-2 text-sm font-semibold" aria-label="Steps">
        {["Plan", "Your details", "Payment"].map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span className={i === 1 ? "score grid h-7 w-7 place-items-center rounded-full bg-ink text-bg"
              : i === 0 ? "grid h-7 w-7 place-items-center rounded-full bg-brand-soft text-brand" : "score grid h-7 w-7 place-items-center rounded-full border border-line text-ink-3"}>
              {i === 0 ? <Icon d={ICONS.check} className="h-4 w-4" /> : i + 1}
            </span>
            <span className={i === 1 ? "text-ink" : "text-ink-3"}>{s}</span>
            {i < 2 && <span className="mx-1 h-px w-6 bg-line" aria-hidden />}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_520px]">
          <DetailsForm plan={plan.code} email={me.email ?? ""} initial={last ?? null} />
        </div>
        <aside className="min-w-0 flex-[1_1_280px] md:sticky md:top-20">
          <Card className="space-y-4 p-5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-3">Your plan</p>
              <p className="mt-1 text-lg font-bold">{plan.name}</p>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="score text-[36px] font-bold leading-none">{inr(plan.price_inr)}</span>
              <span className="text-sm text-ink-2">/ {per}</span>
            </div>
            <dl className="space-y-2 border-t border-line pt-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-ink-2">Tournaments</dt><dd className="font-medium">{what}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-2">Valid for</dt><dd className="font-medium">{span}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-2">Host Gmail</dt><dd className="min-w-0 truncate font-medium">{me.email}</dd></div>
            </dl>
            <p className="border-t border-line pt-3 text-xs text-ink-3">
              Host access goes to the Gmail you&apos;re signed in with. To use a different one, sign out and sign in with it first.
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}

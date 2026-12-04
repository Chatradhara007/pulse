import { Card, Icon, ICONS } from "@/components/ui";
import { getWhoami } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { type Plan, PlanPicker } from "./plans";

export const metadata = { title: "Host on PULSE" };

const STEPS = [
  { icon: ICONS.trophy, title: "Pick a plan", body: "One event, a month or a full season." },
  { icon: ICONS.users, title: "Your details", body: "Name, club and contact, so players know who runs the event." },
  { icon: ICONS.check, title: "Pay securely", body: "Card, UPI or netbanking through Razorpay. Receipt by email." },
  { icon: ICONS.calendar, title: "Start hosting", body: "Host access switches on for your Gmail as soon as payment clears." },
];

const RULES = [
  ["One tournament at a time", "Finish one event before you create the next."],
  ["Counted when you end it", "A tournament uses up its place on your plan when you press Submit results, not when you create it."],
  ["Your event never gets cut off", "If your plan ends mid-event, you stay the host until you submit its results."],
  ["Cancelled before play? Not counted", "Cancel before any match is finished and you get that tournament back."],
];

/** Public: anyone can see the plans. Choosing one needs a Google sign-in. */
export default async function RegisterHostPage() {
  const me = await getWhoami();
  const supabase = await createClient();
  const { data } = await supabase.from("host_plans")
    .select("code, name, blurb, price_inr, tournament_quota, duration_days, billing, features, recommended, sort")
    .eq("active", true).order("sort");
  const plans = (data ?? []) as Plan[];

  return (
    <div className="mx-auto max-w-6xl space-y-10 md:space-y-12">
      <header className="space-y-2 pt-2 text-center md:space-y-3 md:pt-10">
        <h1 className="text-[26px] font-extrabold leading-[1.1] tracking-[-0.02em] md:text-[56px] md:leading-[1.05] md:tracking-[-0.03em]">Pick a plan for how often you host</h1>
        <p className="text-sm text-ink-2 md:text-lg">Run one tournament or a full season. Launch prices are live now.</p>
      </header>

      {plans.length ? <PlanPicker plans={plans} signedIn={me.signed_in} />
        : <Card className="p-6 text-center text-ink-2">Plans aren&apos;t available right now. Please check back soon.</Card>}

      <section className="space-y-4">
        <h2 className="text-lg font-bold tracking-tight md:text-xl">How it works</h2>
        <ol className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <Card key={s.title} className="space-y-2 p-4 md:space-y-3 md:p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft text-brand md:h-10 md:w-10 md:rounded-xl"><Icon d={s.icon} className="h-4 w-4 md:h-5 md:w-5" /></span>
                <span className="score text-lg font-bold text-ink-3 md:text-2xl">0{i + 1}</span>
              </div>
              <p className="text-sm font-bold md:text-base">{s.title}</p>
              <p className="text-xs leading-relaxed text-ink-2 md:text-sm">{s.body}</p>
            </Card>
          ))}
        </ol>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold tracking-tight md:text-xl">The rules, up front</h2>
        <Card className="divide-y divide-line">
          {RULES.map(([t, b]) => (
            <div key={t} className="grid gap-1 px-4 py-3 md:grid-cols-[280px_1fr] md:gap-6 md:px-5 md:py-4">
              <p className="text-sm font-semibold md:text-base">{t}</p>
              <p className="text-xs leading-relaxed text-ink-2 md:text-[15px]">{b}</p>
            </div>
          ))}
        </Card>
        <p className="text-xs text-ink-3">Prices include GST. Payments are handled by Razorpay; PULSE never sees your card details.</p>
      </section>
    </div>
  );
}

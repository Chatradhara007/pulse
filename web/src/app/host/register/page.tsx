import { Card, CourtGraphic, Icon, ICONS } from "@/components/ui";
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
    <div className="mx-auto max-w-6xl space-y-12">
      <header className="relative overflow-hidden rounded-3xl border border-line bg-surface px-6 py-10 text-center md:px-10 md:py-12">
        <CourtGraphic className="pointer-events-none absolute -left-6 -bottom-24 h-72 text-brand opacity-[0.10]" />
        <CourtGraphic className="pointer-events-none absolute -right-6 -top-24 h-72 rotate-180 text-brand opacity-[0.10]" />
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink-3">For organisers</p>
        <h1 className="mx-auto mt-3 max-w-xl text-[32px] font-bold leading-tight tracking-tight md:text-[44px]">Host your tournament on PULSE</h1>
        <p className="mx-auto mt-3 max-w-lg text-ink-2">
          Registration, draws, live scoring and results in one place. Choose how often you host.
        </p>
      </header>

      {plans.length ? <PlanPicker plans={plans} signedIn={me.signed_in} />
        : <Card className="p-6 text-center text-ink-2">Plans aren&apos;t available right now. Please check back soon.</Card>}

      <section className="space-y-4">
        <h2 className="text-xl font-bold tracking-tight">How it works</h2>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <Card key={s.title} className="space-y-3 p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand"><Icon d={s.icon} /></span>
                <span className="score text-2xl font-bold text-ink-3">0{i + 1}</span>
              </div>
              <p className="font-bold">{s.title}</p>
              <p className="text-sm text-ink-2">{s.body}</p>
            </Card>
          ))}
        </ol>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-bold tracking-tight">The rules, up front</h2>
        <Card className="divide-y divide-line">
          {RULES.map(([t, b]) => (
            <div key={t} className="grid gap-1 px-5 py-4 md:grid-cols-[280px_1fr] md:gap-6">
              <p className="font-semibold">{t}</p>
              <p className="text-[15px] text-ink-2">{b}</p>
            </div>
          ))}
        </Card>
        <p className="text-xs text-ink-3">Prices include GST. Payments are handled by Razorpay; PULSE never sees your card details.</p>
      </section>
    </div>
  );
}

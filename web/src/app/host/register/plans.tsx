"use client";

import { useState } from "react";
import { ButtonLink, cx, Icon, ICONS, Pill } from "@/components/ui";

export type Plan = {
  code: string; name: string; blurb: string; price_inr: number; tournament_quota: number | null;
  duration_days: number | null; billing: "event" | "monthly" | "yearly"; features: string[]; recommended: boolean; sort: number;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/**
 * Three cards like a classic pricing table: Single event on the left, the
 * recommended plan in the middle, Pro on the right. The Monthly/Yearly switch
 * swaps the middle and right cards; Single never changes.
 */
export function PlanPicker({ plans, signedIn }: { plans: Plan[]; signedIn: boolean }) {
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const by = (code: string) => plans.find((p) => p.code === code);
  const cards = [by("single"), by(period), by(period === "monthly" ? "pro_monthly" : "pro_yearly")].filter((p): p is Plan => !!p);

  // real saving of Pro yearly against 12 months of Pro monthly
  const pm = by("pro_monthly"), py = by("pro_yearly");
  const save = pm && py ? Math.floor((1 - py.price_inr / (pm.price_inr * 12)) * 100) : 0;

  return (
    <div className="space-y-8">
      <div className="flex justify-center">
        <div className="inline-flex rounded-full border border-line bg-surface p-1" role="tablist" aria-label="Billing">
          {(["monthly", "yearly"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={period === k} onClick={() => setPeriod(k)}
              className={cx("inline-flex min-h-10 items-center gap-2 rounded-full px-5 text-sm font-semibold transition",
                period === k ? "bg-ink text-bg" : "text-ink-2 hover:text-ink")}>
              {k === "monthly" ? "Monthly" : "Yearly"}
              {k === "yearly" && save > 0 && (
                <span className={cx("rounded-full px-2 py-0.5 text-[11px] font-bold", period === k ? "bg-ball text-[#0d0f11]" : "bg-brand-soft text-brand")}>
                  Save up to {save}%
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {cards.map((p) => <PlanCard key={p.code} p={p} signedIn={signedIn} featured={p.code === period} />)}
      </div>
    </div>
  );
}

function PlanCard({ p, signedIn, featured }: { p: Plan; signedIn: boolean; featured: boolean }) {
  const headline = p.tournament_quota == null ? "Unlimited events" : p.tournament_quota === 1 ? "One event" : `${p.tournament_quota} events`;
  const per = p.billing === "event" ? "one event" : p.billing === "monthly" ? "month" : "year";
  const perEvent = p.tournament_quota && p.tournament_quota > 1 ? Math.round(p.price_inr / p.tournament_quota) : null;
  const next = `/host/register/details?plan=${p.code}`;
  const href = signedIn ? next : `/login?next=${encodeURIComponent(next)}`;

  return (
    <article className={cx(
      "relative flex flex-col rounded-3xl border p-6 md:p-7",
      featured
        ? "border-brand bg-[linear-gradient(180deg,var(--brand-soft),var(--surface)_70%)] shadow-[0_0_0_1px_var(--brand)]"
        : "border-line bg-surface",
    )}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px] font-bold">{p.name}</p>
        {featured && <Pill tone="brand" className="uppercase tracking-[0.08em]">Recommended</Pill>}
      </div>
      <h2 className="mt-5 text-[26px] font-bold leading-tight tracking-tight md:text-[28px]">{headline}</h2>
      <p className="mt-1.5 text-[15px] text-ink-2">{p.blurb}</p>

      <ButtonLink href={href} variant={featured ? "primary" : "secondary"} className="mt-6 w-full rounded-full">
        Choose {p.name}
      </ButtonLink>

      <div className="mt-6 flex items-baseline gap-1.5">
        <span className="score text-[40px] font-bold leading-none">{inr(p.price_inr)}</span>
        <span className="text-sm text-ink-2">/ {per}</span>
      </div>
      <p className="mt-1 text-xs text-ink-3">
        Inclusive of GST{perEvent ? ` · ${inr(perEvent)} per event` : ""}{p.duration_days == null ? " · no end date" : ""}
      </p>

      <ul className="mt-6 space-y-3 border-t border-line pt-5 text-[15px]">
        {p.features.map((f) => (
          <li key={f} className="flex items-start gap-3">
            <Icon d={ICONS.check} className={cx("mt-0.5 h-[18px] w-[18px] shrink-0", featured ? "text-brand" : "text-ink-3")} />
            <span className={f.includes("coming soon") ? "text-ink-3" : ""}>{f}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

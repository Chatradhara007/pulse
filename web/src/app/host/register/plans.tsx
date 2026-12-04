"use client";

import { useState } from "react";
import { ButtonLink, cx, Icon, ICONS } from "@/components/ui";

export type Plan = {
  code: string; name: string; blurb: string; price_inr: number; tournament_quota: number | null;
  duration_days: number | null; billing: "event" | "monthly" | "yearly"; features: string[]; recommended: boolean; sort: number;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const savePct = (was: number, now: number) => Math.floor((1 - now / was) * 100);

/** Price-card copy that is about how the price is shown, not what the plan is
 *  (the plan itself lives in host_plans). "was" = the struck-through compare price. */
const SHOW: Record<string, { tag?: string; was?: (by: (c: string) => Plan | undefined) => number | undefined; note: string; offer?: string; grow?: boolean }> = {
  single: { offer: "Introductory offer", note: "No end date" },
  monthly: { tag: "Recommended", was: (by) => (by("single")?.price_inr ?? 0) * 2 || undefined, note: "vs. two single events" },
  pro_monthly: { tag: "Best for organisers", was: () => 3999, note: "Launch price", grow: true },
  yearly: { tag: "Recommended", was: (by) => (by("monthly")?.price_inr ?? 0) * 12 || undefined, note: "" },
  pro_yearly: { tag: "Best for organisers", was: (by) => (by("pro_monthly")?.price_inr ?? 0) * 12 || undefined, note: "", grow: true },
};

const GROW = [
  ["WhatsApp alerts to players", "Send match times, court calls and results straight to every player."],
  ["Sponsor invites", "Invite brands to sponsor your tournament."],
  ["Food stall invites", "Bring food brands on board to set up stalls at your event."],
  ["Food ordering for players", "Players order from the stalls on the website during the event."],
  ["Food sales tracking", "Track sales live and give every stall its own dashboard."],
] as const;

/**
 * Monthly: Single event · Monthly (recommended) · Pro. Yearly: Yearly
 * (recommended) · Pro yearly. Struck-through prices are the real comparison
 * (two single events, or 12 months of the monthly plan), except Pro monthly's
 * launch price.
 */
export function PlanPicker({ plans, signedIn }: { plans: Plan[]; signedIn: boolean }) {
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const by = (code: string) => plans.find((p) => p.code === code);
  const codes = period === "monthly" ? ["single", "monthly", "pro_monthly"] : ["yearly", "pro_yearly"];
  const cards = codes.map(by).filter((p): p is Plan => !!p);

  const pm = by("pro_monthly"), py = by("pro_yearly");
  const save = pm && py ? savePct(pm.price_inr * 12, py.price_inr) : 0;

  return (
    <div className="space-y-7 md:space-y-10">
      <div className="flex justify-center">
        <div className="inline-flex rounded-full border border-line bg-surface p-1.5" role="tablist" aria-label="Billing">
          {(["monthly", "yearly"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={period === k} onClick={() => setPeriod(k)}
              className={cx("inline-flex min-h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold transition md:min-h-11 md:gap-2.5 md:px-6 md:text-[15px]",
                period === k ? "bg-ink text-bg shadow-sm" : "text-ink-2 hover:text-ink")}>
              {k === "monthly" ? "Monthly" : "Yearly"}
              {k === "yearly" && save > 0 && (
                <span className="rounded-full bg-ball px-2 py-0.5 text-[11px] font-bold text-[#0d0f11] md:px-2.5 md:text-xs">Save up to {save}%</span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className={cx("mx-auto grid items-start gap-4 md:gap-5", cards.length === 3 ? "max-w-6xl lg:grid-cols-3" : "max-w-[800px] md:grid-cols-2")}>
        {cards.map((p) => <PlanCard key={p.code} p={p} by={by} signedIn={signedIn} />)}
      </div>
    </div>
  );
}

function PlanCard({ p, by, signedIn }: { p: Plan; by: (c: string) => Plan | undefined; signedIn: boolean }) {
  const show = SHOW[p.code] ?? { note: "" };
  const featured = show.tag === "Recommended";
  const headline = p.tournament_quota == null ? "Unlimited events" : p.tournament_quota === 1 ? "One event" : `${p.tournament_quota} events`;
  const per = p.billing === "event" ? "event" : p.billing === "monthly" ? "month" : "year";
  const was = show.was?.(by);
  const showWas = was != null && was > p.price_inr;
  const note = show.note || (p.billing === "yearly" && was ? `vs. ${inr(was / 12)} × 12 months` : "");
  const next = `/host/register/details?plan=${p.code}`;
  const href = signedIn ? next : `/login?next=${encodeURIComponent(next)}`;
  const comingSoon = p.features.filter((f) => f.includes("coming soon"));
  const features = p.features.filter((f) => !f.includes("coming soon") && !f.startsWith("Everything in"));

  return (
    <article className={cx(
      "flex flex-col rounded-2xl p-5 md:rounded-[28px] md:p-8",
      featured
        ? "border-2 border-brand bg-[linear-gradient(180deg,var(--brand-soft),var(--surface)_55%)]"
        : "border border-line bg-surface",
    )}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold md:text-[15px]">{p.name}</p>
        {show.tag && <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-brand md:text-[12px]">{show.tag}</p>}
      </div>
      <h2 className="mt-4 text-2xl font-extrabold leading-none tracking-tight md:mt-6 md:text-[32px]">{headline}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-2 md:mt-3 md:text-[15px]">{p.blurb}</p>

      <div className="mt-4 md:mt-6">
        {showWas ? (
          <div className="flex items-center gap-2.5">
            <s className="text-sm font-bold text-ink-3 md:text-lg">{inr(was!)}</s>
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand md:px-2.5 md:text-xs">Save {savePct(was!, p.price_inr)}%</span>
          </div>
        ) : show.offer ? (
          <span className="inline-block rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand md:px-2.5 md:text-xs">{show.offer}</span>
        ) : null}
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="text-[30px] font-extrabold leading-none tracking-tight md:text-[52px]">{inr(p.price_inr)}</span>
          <span className="text-sm text-ink-2 md:text-base">/ {per}</span>
        </div>
        {note && <p className="mt-1.5 text-xs text-ink-2 md:mt-2 md:text-sm">{note}</p>}
      </div>

      <ButtonLink href={href} variant={featured ? "primary" : "secondary"} className="mt-5 min-h-10 w-full rounded-full text-sm font-bold md:mt-6 md:min-h-12 md:text-base">
        Choose {p.name}
      </ButtonLink>

      <ul className="mt-5 space-y-2.5 border-t border-line pt-5 text-sm md:mt-6 md:space-y-3.5 md:pt-6 md:text-[15px]">
        {features.map((f) => (
          <li key={f} className="flex items-start gap-3">
            <Icon d={ICONS.check} className="mt-0.5 h-4 w-4 shrink-0 md:h-[18px] md:w-[18px] text-brand" />
            <span>{f}</span>
          </li>
        ))}
      </ul>

      {show.grow && (
        <div className="mt-5 rounded-xl border border-line bg-surface-2 p-4 md:mt-6 md:rounded-2xl md:p-5">
          <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-brand md:gap-2.5 md:text-[12px]">
            Grow your event
            <span className="rounded-full bg-ball px-1.5 py-0.5 text-[10px] tracking-normal text-[#0d0f11] md:px-2 md:text-[11px]">NEW</span>
          </p>
          <ul className="mt-3 space-y-3 md:mt-4 md:space-y-4">
            {GROW.map(([t, d]) => (
              <li key={t} className="flex items-start gap-3">
                <Icon d={ICONS.check} className="mt-0.5 h-4 w-4 shrink-0 md:h-[18px] md:w-[18px] text-brand" />
                <span><b className="block text-sm font-semibold md:text-[15px]">{t}</b><span className="text-xs leading-relaxed text-ink-2 md:text-sm">{d}</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {comingSoon.map((f) => (
        <p key={f} className="mt-4 flex items-start gap-3 text-sm text-ink-3 md:mt-5 md:text-[15px]">
          <Icon d={ICONS.check} className="mt-0.5 h-4 w-4 shrink-0 md:h-[18px] md:w-[18px]" />{f}
        </p>
      ))}
    </article>
  );
}

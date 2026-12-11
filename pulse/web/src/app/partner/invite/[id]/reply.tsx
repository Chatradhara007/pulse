"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink, Card, cx, inputCls, Notice } from "@/components/ui";
import { VegMark } from "@/components/veg-mark";
import { rupees } from "@/lib/food";
import { fmtDateRange } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { InviteView } from "../../types";

const REASONS = ["Booked that weekend", "Too far for us", "Not enough staff", "Ask me next time"];

function hoursLeft(iso: string) {
  const h = Math.floor((new Date(iso).getTime() - Date.now()) / 3600e3);
  return h < 1 ? "less than an hour" : `${h} hour${h === 1 ? "" : "s"}`;
}

/** The invite: details, then accept (choose items) or decline (with a reason). */
export function InviteReply({ v, code, self, signedIn, email }: {
  v: InviteView | null; code: string | null; self: string; signedIn: boolean; email: string | null;
}) {
  const [step, setStep] = useState<"invite" | "pick" | "decline" | "accepted" | "declined">("invite");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [delivery, setDelivery] = useState(false);
  const [fee, setFee] = useState(0);
  const [reason, setReason] = useState(REASONS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const login = `/login?next=${encodeURIComponent(self)}`;

  if (!v) {
    return (
      <div className="space-y-4 py-10">
        <Notice tone="danger" title="We couldn't open this invite">
          The link may be incomplete. Open it again from the email or WhatsApp message{signedIn && email ? ` (you're signed in as ${email})` : ""}.
        </Notice>
        {!signedIn && <ButtonLink href={login}>Sign in</ButtonLink>}
      </div>
    );
  }

  async function reply(accept: boolean) {
    setBusy(true); setError(null);
    const items = v!.me?.items.filter((i) => !off.has(i.id)).map((i) => i.id) ?? null;
    const { error } = await createClient().rpc("respond_food_invite", {
      p_invite: v!.id, p_code: code, p_accept: accept, p_reason: accept ? null : reason,
      p_items: accept ? items : null, p_delivery: accept && delivery, p_delivery_fee: accept && delivery ? fee : 0,
    });
    setBusy(false);
    if (error) { setError(error.message); return; }
    setStep(accept ? "accepted" : "declined");
  }

  const header = (
    <div className="flex items-center gap-2 pt-2">
      <span className="text-xs font-semibold uppercase tracking-[0.1em] text-ink-2">Food partner</span>
    </div>
  );

  if (step === "accepted") {
    return (
      <div className="space-y-4 py-12 text-center">
        <span aria-hidden className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-soft text-3xl text-brand">✓</span>
        <h1 className="text-2xl font-bold">You&apos;re in</h1>
        <p className="mx-auto max-w-sm text-ink-2">
          {v.me?.name} is set for {v.tournament}. On the day, open your kitchen screen and switch on “Taking orders”. Players see your menu from then.
        </p>
        <ButtonLink href="/partner" className="w-full">Go to my events</ButtonLink>
      </div>
    );
  }
  if (step === "declined") {
    return (
      <div className="space-y-3 py-12 text-center">
        <h1 className="text-2xl font-bold">Reply sent</h1>
        <p className="text-ink-2">The organiser knows you can&apos;t make it. You&apos;ll still get invites to other events.</p>
        {v.me && <ButtonLink variant="secondary" href="/partner">My events</ButtonLink>}
      </div>
    );
  }

  const closed = v.status !== "pending";
  const statusText: Record<string, string> = {
    accepted: "You've accepted this invite.", declined: "You declined this invite.",
    cancelled: "The organiser cancelled this invite.", expired: "This invite has expired. Ask the organiser to send a new one.",
  };

  if (step === "pick" && v.me) {
    const chosen = v.me.items.filter((i) => !off.has(i.id));
    return (
      <div className="space-y-5 pb-10">
        {header}
        <button type="button" className="text-sm text-ink-2" onClick={() => setStep("invite")}>← Back</button>
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">What are you bringing?</h1>
          <p className="text-sm text-ink-2">From your saved menu. Untick anything you won&apos;t have that day.</p>
        </div>
        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {v.me.items.map((i) => {
            const on = !off.has(i.id);
            return (
              <label key={i.id} className="flex cursor-pointer items-center gap-3 px-4 py-3">
                <input type="checkbox" className="h-5 w-5 accent-[var(--color-brand)]" checked={on}
                  onChange={() => { const n = new Set(off); if (on) n.add(i.id); else n.delete(i.id); setOff(n); }} />
                <VegMark veg={i.veg} />
                <span className={cx("min-w-0 flex-1", !on && "text-ink-3")}>{i.name}<span className="block text-xs text-ink-3">{i.section}</span></span>
                <span className={cx("score text-lg font-bold", !on && "text-ink-3")}>{rupees(i.price)}</span>
              </label>
            );
          })}
        </div>
        <div className="space-y-3 rounded-2xl border border-line p-4">
          <label className="flex items-center gap-4">
            <span className="flex-1"><b className="block">Deliver to courts</b><span className="text-sm text-ink-2">You have someone to carry orders to players</span></span>
            <input type="checkbox" className="h-6 w-6 accent-[var(--color-brand)]" checked={delivery} onChange={(e) => setDelivery(e.target.checked)} />
          </label>
          {delivery && (
            <label className="flex items-center gap-3 text-sm">
              <span className="flex-1 font-semibold">Delivery fee (₹, 0 for free)</span>
              <input type="number" min={0} max={500} className={cx(inputCls, "score w-28 text-lg")} value={fee}
                onChange={(e) => setFee(Math.max(0, Math.min(500, Number(e.target.value) || 0)))} />
            </label>
          )}
        </div>
        {error && <Notice tone="danger">{error}</Notice>}
        <Button className="min-h-14 w-full text-base" disabled={busy || !chosen.length} onClick={() => void reply(true)}>
          {busy ? "Confirming…" : `Confirm · ${chosen.length} item${chosen.length === 1 ? "" : "s"}`}
        </Button>
      </div>
    );
  }

  if (step === "decline") {
    return (
      <div className="space-y-5 pb-10">
        {header}
        <button type="button" className="text-sm text-ink-2" onClick={() => setStep("invite")}>← Back</button>
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">No problem</h1>
          <p className="text-sm text-ink-2">Tell the organiser why (they&apos;ll see this).</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}
              className={cx("min-h-10 rounded-full border px-3.5 text-sm font-semibold", reason === r ? "border-ink bg-ink text-bg" : "border-line")}>{r}</button>
          ))}
        </div>
        <input className={inputCls} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Your reason" />
        {error && <Notice tone="danger">{error}</Notice>}
        <Button variant="secondary" className="min-h-12 w-full" disabled={busy} onClick={() => void reply(false)}>{busy ? "Sending…" : "Send reply"}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10">
      {header}
      <div className="space-y-1">
        {!closed && <span className="text-xs font-bold uppercase tracking-[0.08em] text-lv-med">You&apos;re invited</span>}
        <h1 className="text-[26px] font-bold leading-tight">Set up a food stall at {v.tournament}</h1>
        <p className="text-sm text-ink-2">{v.host} invited {v.place}.{!closed && ` Reply within ${hoursLeft(v.expires_at)}.`}</p>
      </div>

      {closed && <Notice tone={v.status === "accepted" ? "brand" : "warn"}>{statusText[v.status]}{v.status === "accepted" && <> <Link className="font-semibold underline" href="/partner">My events</Link></>}</Notice>}
      {!closed && v.for_other_partner && (
        <Notice tone="danger">This invite was sent to a different food place. You&apos;re signed in as {email}.</Notice>
      )}

      <Card className="divide-y divide-line px-4">
        <div className="flex gap-3 py-3"><span className="w-24 text-sm text-ink-2">When</span><span className="font-semibold">{fmtDateRange(v.starts_on, v.ends_on)}</span></div>
        {v.venue && <div className="flex gap-3 py-3"><span className="w-24 text-sm text-ink-2">Where</span><span className="font-semibold">{v.venue}</span></div>}
        {v.players > 0 && <div className="flex gap-3 py-3"><span className="w-24 text-sm text-ink-2">Crowd</span><span><span className="score text-xl font-bold">{v.players}</span> <span className="text-sm text-ink-2">players, plus guests</span></span></div>}
        {v.other_stalls.length > 0 && <div className="flex gap-3 py-3"><span className="w-24 text-sm text-ink-2">Other stalls</span><span className="font-semibold">{v.other_stalls.join(", ")}</span></div>}
      </Card>

      {v.note && (
        <Card className="space-y-1 bg-surface-2 p-4">
          <p className="text-sm font-semibold text-ink-2">Note from the organiser</p>
          <p className="text-[15px] leading-relaxed">“{v.note}”</p>
        </Card>
      )}

      <div className="space-y-2.5 text-sm">
        <p className="font-semibold text-ink-2">How it works</p>
        {["Players order from their phones. Orders ring on your phone or tablet.", "They pay straight to your UPI ID, or at your counter.", "Your menu is saved, so the next event is one tap."].map((t, i) => (
          <p key={i} className="flex gap-3"><span className="score w-4 text-lg text-brand">{i + 1}</span><span>{t}</span></p>
        ))}
      </div>

      {error && <Notice tone="danger">{error}</Notice>}
      {!closed && !v.for_other_partner && (
        <div className="space-y-2.5">
          {!signedIn ? (
            <>
              <ButtonLink href={login} className="min-h-14 w-full text-base">Sign in to accept</ButtonLink>
              <ButtonLink variant="secondary" href={login} className="w-full">Sign in to decline</ButtonLink>
              <p className="text-center text-xs text-ink-3">Sign in with any Google account you use for the business. This link keeps your invite.</p>
            </>
          ) : !v.me ? (
            <>
              <ButtonLink href={`/partner/setup?next=${encodeURIComponent(self)}`} className="min-h-14 w-full text-base">Accept and set up (2 minutes)</ButtonLink>
              <Button variant="secondary" className="w-full" onClick={() => setStep("decline")}>Can&apos;t make it</Button>
            </>
          ) : !v.me.items.length ? (
            <>
              <ButtonLink href={`/partner/setup?step=2&next=${encodeURIComponent(self)}`} className="min-h-14 w-full text-base">Add your menu to accept</ButtonLink>
              <Button variant="secondary" className="w-full" onClick={() => setStep("decline")}>Can&apos;t make it</Button>
            </>
          ) : (
            <>
              <Button className="min-h-14 w-full text-base" onClick={() => setStep("pick")}>Accept invite</Button>
              <Button variant="secondary" className="w-full" onClick={() => setStep("decline")}>Can&apos;t make it</Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

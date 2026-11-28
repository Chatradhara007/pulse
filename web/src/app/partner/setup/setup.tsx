"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, cx, Field, inputCls, Notice } from "@/components/ui";
import { VegMark } from "@/components/veg-mark";
import { type MenuDraft, parseMenu, rupees } from "@/lib/food";
import { createClient } from "@/lib/supabase/client";
import type { PartnerItem, PartnerProfile } from "../types";

const KINDS = ["Chai & snacks", "Coffee", "Juices & smoothies", "Healthy bowls", "South Indian", "North Indian", "Burgers & sandwiches", "Desserts"];

/** Menu back to the text form people edit ("Section" lines, then "Name price"). */
function toText(items: PartnerItem[]) {
  let sec = "";
  const out: string[] = [];
  for (const i of [...items].sort((a, b) => a.sort - b.sort)) {
    if (i.section !== sec) { if (out.length) out.push(""); out.push(i.section); sec = i.section; }
    out.push(`${i.name} ${i.price}${i.veg ? "" : " (non veg)"}`);
  }
  return out.join("\n");
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={cx("relative h-7 w-12 shrink-0 rounded-full transition", on ? "bg-brand" : "bg-line")}>
      <span className={cx("absolute top-1 h-5 w-5 rounded-full bg-bg transition-all", on ? "left-6" : "left-1")} />
    </button>
  );
}

/** One-time setup for a food place (also the "Menu & details" editor). */
export function PartnerSetup({ existing, email, next, startStep }: {
  existing: { partner: PartnerProfile; items: PartnerItem[] } | null; email: string; next: string | null; startStep: number;
}) {
  const router = useRouter();
  const editing = !!existing;
  const [step, setStep] = useState(startStep);
  const p = existing?.partner;
  const [f, setF] = useState({
    name: p?.name ?? "", area: p?.area ?? "", phone: p?.phone ?? "", cuisines: p?.cuisines ?? [] as string[],
    upi_id: p?.upi_id ?? "", pay_upi: p?.pay_upi ?? true, pay_counter: p?.pay_counter ?? true,
  });
  const [text, setText] = useState(existing?.items.length ? toText(existing.items) : "");
  const [menu, setMenu] = useState<MenuDraft[] | null>(existing?.items.length ? existing.items.map((i) => ({ name: i.name, price: i.price, section: i.section, veg: i.veg })) : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const phoneOk = f.phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "").length === 10;
  const step1Ok = f.name.trim().length >= 2 && phoneOk;
  const upiOk = !f.pay_upi || /^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9.-]{2,64}$/.test(f.upi_id.trim());
  const step3Ok = upiOk && (f.pay_upi || f.pay_counter);

  async function save() {
    setBusy(true); setError(null); setSaved(false);
    const db = createClient();
    const r1 = await db.rpc("save_food_partner", { p_value: { ...f, upi_id: f.upi_id.trim() || null } });
    if (r1.error) { setBusy(false); setError(r1.error.message); if (/name|phone/i.test(r1.error.message)) setStep(1); return; }
    if (menu?.length) {
      const r2 = await db.rpc("save_food_partner_menu", { p_items: menu });
      if (r2.error) { setBusy(false); setError(r2.error.message); setStep(2); return; }
    }
    setBusy(false);
    if (editing && !next) { setSaved(true); router.refresh(); return; }
    router.push(next ?? "/partner");
    router.refresh();
  }

  const read = () => {
    const m = parseMenu(text);
    setMenu(m);
    setError(m.length ? null : "We couldn't find any items. Put each item on its own line with its price, like “Masala chai 40”.");
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex items-center gap-3">
        <p className="text-sm font-semibold uppercase tracking-[0.08em] text-ink-2">{editing ? "Menu & details" : "Food partner setup"}</p>
        <span className="ml-auto text-sm text-ink-2">Step <span className="score text-base text-ink">{step}</span> of 3</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {[1, 2, 3].map((n) => (
          <button key={n} type="button" disabled={!editing && n > step} onClick={() => setStep(n)} aria-label={`Step ${n}`}
            className={cx("h-1.5 rounded-full", n <= step ? "bg-brand" : "bg-line")} />
        ))}
      </div>

      {saved && <Notice tone="brand">Saved. Your next invite uses this menu and these details.</Notice>}

      {step === 1 && (
        <section className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold">Your food place</h1>
            <p className="text-sm text-ink-2">Set up once. Organisers on PULSE can then invite you, and you say yes in one tap. Signed in as {email}.</p>
          </div>
          <Field label="Name players will see"><input className={inputCls} value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Green Bowl Co." /></Field>
          <Field label="Area"><input className={inputCls} value={f.area} maxLength={60} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="e.g. Banjara Hills" /></Field>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">What you serve</p>
            <div className="flex flex-wrap gap-2">
              {KINDS.map((k) => {
                const on = f.cuisines.includes(k);
                return (
                  <button key={k} type="button" aria-pressed={on}
                    onClick={() => setF({ ...f, cuisines: on ? f.cuisines.filter((x) => x !== k) : [...f.cuisines, k].slice(0, 8) })}
                    className={cx("min-h-10 rounded-full border px-3.5 text-sm font-semibold", on ? "border-ink bg-ink text-bg" : "border-line text-ink")}>{k}</button>
                );
              })}
            </div>
          </div>
          <Field label="Phone for order calls"><input className={inputCls} type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="98765 43210" /></Field>
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="flex gap-2">
            <Button className="min-h-12 flex-1 text-base" disabled={!step1Ok} onClick={() => setStep(2)}>Next: your menu</Button>
            {editing && <Button variant="secondary" className="min-h-12" disabled={busy || !step1Ok} onClick={() => void save()}>Save</Button>}
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold">Your menu</h1>
            <p className="text-sm text-ink-2">Paste it the way you&apos;d type it on WhatsApp: a line for each section, then one item per line with its price.</p>
          </div>
          {menu === null ? (
            <>
              <textarea className={cx(inputCls, "min-h-64 font-mono text-[15px] leading-relaxed")} aria-label="Your menu" value={text} onChange={(e) => setText(e.target.value)}
                placeholder={"Bowls\nBuddha bowl 240\nChicken rice bowl 280 (non veg)\n\nJuices\nMango smoothie 150\nWatermelon juice 100"} />
              <p className="rounded-xl border border-dashed border-line px-4 py-3 text-center text-sm text-ink-3">Reading a photo of your menu is coming soon.</p>
              <Button className="min-h-12 w-full text-base" disabled={!text.trim()} onClick={read}>Read my menu</Button>
            </>
          ) : (
            <>
              <Notice tone="brand">Found {menu.length} item{menu.length === 1 ? "" : "s"}. Tap the dot to switch veg / non-veg, or × to remove.</Notice>
              <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {menu.map((m, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                    <button type="button" className="grid h-8 w-8 place-items-center" aria-label={`${m.name}: ${m.veg ? "vegetarian" : "non-vegetarian"}, tap to change`}
                      onClick={() => setMenu(menu.map((x, j) => (j === i ? { ...x, veg: !x.veg } : x)))}><VegMark veg={m.veg} /></button>
                    <span className="min-w-0 flex-1"><span className="block truncate">{m.name}</span><span className="text-xs text-ink-3">{m.section}</span></span>
                    <span className="score text-lg font-bold">{rupees(m.price)}</span>
                    <button type="button" className="grid h-8 w-8 place-items-center text-ink-3 hover:text-danger" aria-label={`Remove ${m.name}`}
                      onClick={() => setMenu(menu.filter((_, j) => j !== i))}>×</button>
                  </div>
                ))}
              </div>
              <button type="button" className="text-sm font-semibold text-brand" onClick={() => {
                setText(toText(menu.map((m, i) => ({ ...m, id: String(i), description: "", sort: i }))));
                setMenu(null);
              }}>Edit as text</button>
            </>
          )}
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="flex gap-2">
            <Button variant="secondary" className="min-h-12" onClick={() => setStep(1)}>Back</Button>
            <Button className="min-h-12 flex-1 text-base" disabled={!menu?.length} onClick={() => setStep(3)}>Looks right, next</Button>
            {editing && <Button variant="secondary" className="min-h-12" disabled={busy || !menu?.length} onClick={() => void save()}>Save</Button>}
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold">Getting paid</h1>
            <p className="text-sm text-ink-2">Players pay you directly. PULSE never holds your money.</p>
          </div>
          <Field label="Your UPI ID" hint="The ID you get paid on in GPay, PhonePe or Paytm, like name@okhdfcbank.">
            <input className={inputCls} value={f.upi_id} autoCapitalize="none" onChange={(e) => setF({ ...f, upi_id: e.target.value })} placeholder="yourname@okhdfcbank" />
          </Field>
          <div className="divide-y divide-line rounded-2xl border border-line">
            <div className="flex items-center gap-4 px-4 py-3.5">
              <span className="flex-1"><b className="block">Pay now with UPI</b><span className="text-sm text-ink-2">Their UPI app opens with the amount filled in</span></span>
              <Switch on={f.pay_upi} label="Pay now with UPI" onChange={(v) => setF({ ...f, pay_upi: v })} />
            </div>
            <div className="flex items-center gap-4 px-4 py-3.5">
              <span className="flex-1"><b className="block">Pay at the counter</b><span className="text-sm text-ink-2">Cash or UPI when they collect</span></span>
              <Switch on={f.pay_counter} label="Pay at the counter" onChange={(v) => setF({ ...f, pay_counter: v })} />
            </div>
          </div>
          {!upiOk && f.upi_id && <Notice>That UPI ID doesn&apos;t look right. It looks like name@bank.</Notice>}
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="flex gap-2">
            <Button variant="secondary" className="min-h-12" onClick={() => setStep(2)}>Back</Button>
            <Button className="min-h-12 flex-1 text-base" disabled={busy || !step3Ok || !step1Ok || (!editing && !menu?.length)} onClick={() => void save()}>
              {busy ? "Saving…" : editing ? "Save" : next ? "Finish and go back to the invite" : "Finish setup"}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

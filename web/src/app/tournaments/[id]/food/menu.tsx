"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { VegMark } from "@/components/veg-mark";
import { Button, cx, Field, inputCls, Notice } from "@/components/ui";
import { type FoodItem, type FoodStall, orderLabel, rupees, sections } from "@/lib/food";
import { createClient } from "@/lib/supabase/client";

type Stall = FoodStall & { items: FoodItem[] };
type Recent = { order: string; code: string; number: number; stall: string; at: number };

const ME_KEY = "pulse.food.me";
const RECENT_KEY = "pulse.food.recent";

function load<T>(k: string, fallback: T): T {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function save(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: fine */ }
}

/** Player: browse a stall's menu, build a cart, check out. */
export function FoodMenu({ tournamentId, stalls, courts }: { tournamentId: string; stalls: Stall[]; courts: string[] }) {
  const router = useRouter();
  const [stallId, setStallId] = useState(stalls[0].id);
  const stall = stalls.find((s) => s.id === stallId) ?? stalls[0];
  const [cart, setCart] = useState<Record<string, number>>({});
  const [veg, setVeg] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  useEffect(() => setRecent(load<Recent[]>(RECENT_KEY, []).filter((r) => Date.now() - r.at < 12 * 3600e3)), []);

  const items = stall.items.filter((i) => !veg || i.veg);
  const secs = sections(items);
  const lines = stall.items.filter((i) => cart[i.id]).map((i) => ({ ...i, qty: cart[i.id] }));
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const subtotal = lines.reduce((a, l) => a + l.qty * l.price, 0);

  function bump(id: string, d: number) {
    setCart((c) => {
      const q = Math.max(0, Math.min(20, (c[id] ?? 0) + d));
      const next = { ...c };
      if (q) next[id] = q; else delete next[id];
      return next;
    });
  }

  return (
    <div className="space-y-5">
      {recent.length > 0 && (
        <div className="space-y-2">
          {recent.slice(0, 3).map((r) => (
            <Link key={r.order} href={`/food/${r.order}?code=${r.code}`}
              className="flex items-center gap-3 rounded-xl border border-brand/40 bg-brand-soft px-4 py-3">
              <span className="score text-2xl font-bold text-brand">{orderLabel(r.number)}</span>
              <span className="min-w-0 flex-1 text-sm"><b>Your order</b> at {r.stall}</span>
              <span className="text-sm font-semibold text-brand">Track →</span>
            </Link>
          ))}
        </div>
      )}

      {stalls.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Stalls">
          {stalls.map((s) => (
            <button key={s.id} role="tab" aria-selected={s.id === stall.id}
              onClick={() => { if (s.id !== stall.id) { setStallId(s.id); setCart({}); } }}
              className={cx("shrink-0 rounded-full border px-4 py-2 text-sm font-semibold",
                s.id === stall.id ? "border-ink bg-ink text-bg" : "border-line text-ink-2")}>{s.name}</button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold">{stall.name}</p>
          <p className="text-sm text-ink-2">{[stall.location, stall.delivery ? "pickup or court delivery" : "pickup"].filter(Boolean).join(" · ")}</p>
        </div>
        <button type="button" onClick={() => setVeg(!veg)} aria-pressed={veg}
          className={cx("inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold",
            veg ? "border-[#2eb872] text-[#2eb872]" : "border-line text-ink-2")}><VegMark veg />Veg only</button>
      </div>

      {!stall.accepting && <Notice title="Not taking orders right now">You can still look at the menu. Check back in a bit.</Notice>}

      {secs.map((sec) => (
        <section key={sec} className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-2">{sec}</h2>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {items.filter((i) => i.section === sec).map((i) => {
              const q = cart[i.id] ?? 0;
              return (
                <div key={i.id} className={cx("flex items-center gap-3 px-4 py-3.5", !i.available && "opacity-50")}>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="flex items-center gap-2 font-semibold"><VegMark veg={i.veg} /><span className="truncate">{i.name}</span></p>
                    {i.description && <p className="text-sm text-ink-2">{i.description}</p>}
                    <p className="score text-lg font-bold">{rupees(i.price)}</p>
                  </div>
                  {!i.available ? <span className="text-sm font-semibold text-ink-3">Sold out</span>
                    : !stall.accepting ? null
                    : q === 0 ? (
                      <button type="button" onClick={() => bump(i.id, 1)} aria-label={`Add ${i.name}`}
                        className="min-h-11 rounded-[10px] border border-brand px-5 font-bold text-brand hover:bg-brand-soft">ADD</button>
                    ) : (
                      <div className="flex items-center overflow-hidden rounded-[10px] bg-brand text-brand-ink">
                        <button type="button" className="h-11 w-10 text-xl font-bold" onClick={() => bump(i.id, -1)} aria-label={`One less ${i.name}`}>−</button>
                        <span className="score w-6 text-center text-xl font-bold" aria-live="polite">{q}</span>
                        <button type="button" className="h-11 w-10 text-xl font-bold" onClick={() => bump(i.id, 1)} aria-label={`One more ${i.name}`}>+</button>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {count > 0 && !checkout && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 p-4 backdrop-blur">
          <button type="button" onClick={() => setCheckout(true)}
            className="mx-auto flex min-h-14 w-full max-w-2xl items-center justify-between rounded-2xl bg-brand px-5 text-brand-ink">
            <span className="text-left text-sm font-semibold">{count} item{count > 1 ? "s" : ""}<span className="score block text-xl font-bold leading-none">{rupees(subtotal)}</span></span>
            <span className="text-base font-bold">View cart →</span>
          </button>
        </div>
      )}

      {checkout && (
        <Checkout stall={stall} lines={lines} subtotal={subtotal} courts={courts} bump={bump} onClose={() => setCheckout(false)}
          onPlaced={(r) => {
            const list = [{ ...r, at: Date.now() }, ...load<Recent[]>(RECENT_KEY, [])].slice(0, 10);
            save(RECENT_KEY, list);
            router.push(`/food/${r.order}?code=${r.code}${r.payNow ? "&pay=1" : ""}&t=${tournamentId}`);
          }} />
      )}
    </div>
  );
}

function Checkout({ stall, lines, subtotal, courts, bump, onClose, onPlaced }: {
  stall: Stall; lines: (FoodItem & { qty: number })[]; subtotal: number; courts: string[];
  bump: (id: string, d: number) => void; onClose: () => void;
  onPlaced: (r: Omit<Recent, "at"> & { payNow: boolean }) => void;
}) {
  const [me, setMe] = useState({ name: "", phone: "" });
  useEffect(() => setMe(load(ME_KEY, { name: "", phone: "" })), []);
  const [where, setWhere] = useState<"pickup" | "court">("pickup");
  const [court, setCourt] = useState(courts[0] ?? "");
  const [pay, setPay] = useState<"upi" | "counter">(stall.pay_upi && stall.upi_id ? "upi" : "counter");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fee = where === "court" ? stall.delivery_fee : 0;
  const total = subtotal + fee;
  const phoneOk = me.phone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "").length === 10;
  const canUpi = stall.pay_upi && !!stall.upi_id;
  const ready = me.name.trim().length >= 2 && phoneOk && lines.length > 0 && (where === "pickup" || court.trim());

  // Close on Escape
  const onKey = useMemo(() => (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }, [onClose]);
  useEffect(() => { window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onKey]);

  async function place() {
    setBusy(true); setError(null);
    save(ME_KEY, { name: me.name.trim(), phone: me.phone.trim() });
    const { data, error } = await createClient().rpc("place_food_order", {
      p_stall: stall.id, p_items: lines.map((l) => ({ item: l.id, qty: l.qty })),
      p_name: me.name.trim(), p_phone: me.phone, p_fulfilment: where, p_court: where === "court" ? court.trim() : null,
      p_pay: pay, p_note: note.trim() || null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    setBusy(false);
    if (error) { setError(error.message); return; }
    const r = data as { order: string; code: string; number: number; total: number; upi_id: string | null; stall: string };
    onPlaced({ order: r.order, code: r.code, number: r.number, stall: r.stall, payNow: pay === "upi" });
  }

  return (
    <div className="fade fixed inset-0 z-40 flex items-end justify-center bg-black/60 md:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Your order" onClick={(e) => e.stopPropagation()}
        className="pop max-h-[92dvh] w-full max-w-lg space-y-5 overflow-y-auto rounded-t-3xl border border-line bg-surface p-5 md:rounded-3xl">
        <div className="flex items-center justify-between">
          <p className="text-xl font-bold">Your order · {stall.name}</p>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-ink-2" aria-label="Close">Close</button>
        </div>

        <div className="divide-y divide-line rounded-xl border border-line">
          {lines.map((l) => (
            <div key={l.id} className="flex items-center gap-3 px-4 py-2.5">
              <VegMark veg={l.veg} />
              <span className="min-w-0 flex-1 truncate font-semibold">{l.name}</span>
              <div className="flex items-center rounded-lg border border-line">
                <button type="button" className="h-9 w-8 font-bold" onClick={() => bump(l.id, -1)} aria-label={`One less ${l.name}`}>−</button>
                <span className="score w-5 text-center text-lg">{l.qty}</span>
                <button type="button" className="h-9 w-8 font-bold" onClick={() => bump(l.id, 1)} aria-label={`One more ${l.name}`}>+</button>
              </div>
              <span className="score w-16 text-right text-lg">{rupees(l.qty * l.price)}</span>
            </div>
          ))}
          {!lines.length && <p className="px-4 py-3 text-sm text-ink-2">Your cart is empty.</p>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Your name"><input className={inputCls} autoComplete="name" value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputCls} type="tel" inputMode="tel" autoComplete="tel" value={me.phone} placeholder="98765 43210"
            onChange={(e) => setMe({ ...me, phone: e.target.value })} /></Field>
        </div>

        {stall.delivery && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">How do you want it?</p>
            <div className="grid grid-cols-2 gap-2">
              <Choice on={where === "pickup"} onClick={() => setWhere("pickup")} title="Pick up" sub={stall.location || "At the stall"} />
              <Choice on={where === "court"} onClick={() => setWhere("court")} title="Bring to my court" sub={stall.delivery_fee ? `+ ${rupees(stall.delivery_fee)}` : "Free"} />
            </div>
            {where === "court" && (courts.length ? (
              <select className={inputCls} value={court} onChange={(e) => setCourt(e.target.value)} aria-label="Court">
                {courts.map((c) => <option key={c}>{c}</option>)}
                <option value="Spectator area">Spectator area</option>
              </select>
            ) : <input className={inputCls} placeholder="Which court?" aria-label="Court" value={court} onChange={(e) => setCourt(e.target.value)} />)}
          </div>
        )}

        {(canUpi && stall.pay_counter) && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Payment</p>
            <div className="grid grid-cols-2 gap-2">
              <Choice on={pay === "upi"} onClick={() => setPay("upi")} title="Pay now with UPI" sub="GPay · PhonePe · Paytm" />
              <Choice on={pay === "counter"} onClick={() => setPay("counter")} title="Pay at the counter" sub="Cash or UPI" />
            </div>
          </div>
        )}

        <Field label="Note for the kitchen (optional)">
          <input className={inputCls} maxLength={140} value={note} placeholder="Less spicy, no ice…" onChange={(e) => setNote(e.target.value)} />
        </Field>

        <div className="space-y-1 rounded-xl bg-surface-2 px-4 py-3 text-sm">
          <div className="flex justify-between"><span className="text-ink-2">Items</span><span>{rupees(subtotal)}</span></div>
          {fee > 0 && <div className="flex justify-between"><span className="text-ink-2">Court delivery</span><span>{rupees(fee)}</span></div>}
          <div className="flex items-baseline justify-between pt-1"><span className="font-semibold">Total</span><span className="score text-2xl font-bold">{rupees(total)}</span></div>
        </div>

        {error && <Notice tone="danger">{error}</Notice>}
        <Button className="min-h-14 w-full text-base" disabled={!ready || busy} onClick={() => void place()}>
          {busy ? "Placing order…" : pay === "upi" ? `Place order & pay ${rupees(total)}` : `Place order · ${rupees(total)}`}
        </Button>
        <p className="text-center text-xs text-ink-3">
          {pay === "upi" ? "Next you tap Pay and your UPI app opens with the amount filled in. Money goes straight to the stall." : "Pay when you collect. Show your order number at the counter."}
        </p>
      </div>
    </div>
  );
}

function Choice({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={cx("rounded-xl border p-3 text-left", on ? "border-brand bg-brand-soft" : "border-line")}>
      <span className="block text-sm font-bold">{title}</span>
      <span className="block text-xs text-ink-2">{sub}</span>
    </button>
  );
}

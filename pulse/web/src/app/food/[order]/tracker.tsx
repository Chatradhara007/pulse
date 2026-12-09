"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, cx, Notice } from "@/components/ui";
import { VegMark } from "@/components/veg-mark";
import { type OrderLine, type OrderStatus, orderLabel, rupees, STATUS_TEXT, upiLink } from "@/lib/food";
import { fmtTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

type Status = {
  number: number; status: OrderStatus; times: Partial<Record<OrderStatus, string>>; items: OrderLine[]; note: string;
  fulfilment: "pickup" | "court"; court: string | null; pay_mode: "upi" | "counter"; paid: boolean;
  subtotal: number; delivery_fee: number; total: number; name: string; cancel_reason: string | null; created_at: string;
  stall: { name: string; location: string; upi_id: string | null }; tournament: { id: string; name: string };
};

const STEPS: OrderStatus[] = ["placed", "accepted", "preparing", "ready"];

/** Customer: live status of one order (polls every 5 s until it's done). */
export function OrderTracker({ order, code, payFirst }: { order: string; code: string; payFirst: boolean }) {
  const [s, setS] = useState<Status | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await createClient().rpc("food_order_status", { p_order: order, p_code: code });
    if (error) { setError(error.message); return; }
    if (!data) { setMissing(true); return; }
    setError(null);
    setS((prev) => {
      const next = data as unknown as Status;
      // buzz the phone when the order becomes ready
      if (prev && prev.status !== "ready" && next.status === "ready") { try { navigator.vibrate?.([200, 100, 200]); } catch { /* not supported */ } }
      return next;
    });
  }, [order, code]);

  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => clearInterval(t);
  }, [load]);

  if (missing) return <Notice tone="danger" title="Order not found">This link is incomplete. Open it again from the menu page on the phone you ordered from.</Notice>;
  if (!s) return <p className="py-16 text-center text-ink-2">{error ?? "Loading your order…"}</p>;

  const finished = s.status === "done" || s.status === "cancelled";
  const step = STEPS.indexOf(s.status);
  const needsPay = s.pay_mode === "upi" && !s.paid && !!s.stall.upi_id && s.status !== "cancelled";
  const pay = needsPay ? upiLink(s.stall.upi_id!, s.stall.name, s.total, `PULSE order ${orderLabel(s.number)}`) : "";

  return (
    <div className="space-y-5 pb-10">
      <Link href={`/tournaments/${s.tournament.id}/food`} className="text-sm font-medium text-ink-2 hover:text-ink">← Menu</Link>

      <Card className={cx("space-y-1 p-6 text-center", s.status === "ready" && "border-brand")}>
        <p className="text-sm font-semibold text-ink-2">{s.stall.name}</p>
        <p className={cx("score text-7xl font-bold leading-none", s.status === "cancelled" ? "text-ink-3" : "text-brand")}>{orderLabel(s.number)}</p>
        <p className="pt-2 text-xl font-bold">
          {s.status === "ready" ? (s.fulfilment === "court" ? "On its way to your court" : "Ready! Collect it now") : STATUS_TEXT[s.status]}
        </p>
        <p className="text-sm text-ink-2">
          {s.status === "cancelled" ? s.cancel_reason
            : s.status === "ready" && s.fulfilment === "pickup" ? `Show ${orderLabel(s.number)} at ${s.stall.location || "the stall"}.`
            : s.status === "done" ? "Enjoy!"
            : s.fulfilment === "court" ? `We'll bring it to ${s.court}.` : `Pick up at ${s.stall.location || "the stall"}. Keep this page open.`}
        </p>
      </Card>

      {needsPay && (
        <Card className={cx("space-y-3 p-5", payFirst && "border-brand")}>
          <p className="text-lg font-bold">Pay {rupees(s.total)} to {s.stall.name}</p>
          <a href={pay} className="flex min-h-14 items-center justify-center rounded-2xl bg-brand text-base font-bold text-brand-ink">Pay with UPI app</a>
          <p className="text-sm text-ink-2">
            On a laptop? Pay to <b className="text-ink">{s.stall.upi_id}</b> from your phone. The stall marks it paid once they see the money,
            and this page updates.
          </p>
        </Card>
      )}
      {s.paid && <Notice tone="brand">Paid. Thank you!</Notice>}
      {!s.paid && s.pay_mode === "counter" && s.status !== "cancelled" && <Notice>Pay {rupees(s.total)} at the counter when you collect.</Notice>}

      {!finished && (
        <ol className="grid grid-cols-4 gap-2" aria-label="Order progress">
          {STEPS.map((st, i) => (
            <li key={st} className="space-y-1.5">
              <div className={cx("h-1.5 rounded-full", i <= step ? "bg-brand" : "bg-line", i === step && "animate-pulse")} />
              <p className={cx("text-xs font-semibold", i <= step ? "text-ink" : "text-ink-3")}>{st === "ready" && s.fulfilment === "court" ? "On the way" : STATUS_TEXT[st]}</p>
              {s.times[st] && <p className="text-[11px] text-ink-3">{fmtTime(s.times[st])}</p>}
            </li>
          ))}
        </ol>
      )}

      <Card className="divide-y divide-line">
        {s.items.map((l) => (
          <div key={l.item} className="flex items-center gap-3 px-4 py-2.5 text-[15px]">
            <VegMark veg={l.veg} />
            <span className="min-w-0 flex-1">{l.qty} × {l.name}</span>
            <span className="score text-lg">{rupees(l.qty * l.price)}</span>
          </div>
        ))}
        {s.delivery_fee > 0 && <div className="flex justify-between px-4 py-2.5 text-sm"><span className="text-ink-2">Court delivery</span><span>{rupees(s.delivery_fee)}</span></div>}
        <div className="flex items-baseline justify-between px-4 py-3"><span className="font-semibold">Total</span><span className="score text-2xl font-bold">{rupees(s.total)}</span></div>
        {s.note && <p className="px-4 py-2.5 text-sm text-ink-2">Note: {s.note}</p>}
      </Card>

      {s.status === "placed" && (
        <Button variant="secondary" className="w-full" disabled={busy} onClick={async () => {
          if (!window.confirm("Cancel this order?")) return;
          setBusy(true);
          const { error } = await createClient().rpc("cancel_food_order", { p_order: order, p_code: code });
          setBusy(false);
          if (error) setError(error.message); else void load();
        }}>Cancel order</Button>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <p className="text-center text-xs text-ink-3">Ordered {fmtTime(s.created_at)} as {s.name}. Bookmark this page to come back to it.</p>
    </div>
  );
}
